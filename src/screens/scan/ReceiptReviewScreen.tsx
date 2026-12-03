import { Feather } from '@expo/vector-icons';
import { usePreventRemove } from '@react-navigation/native';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Image, Pressable, StyleSheet, Switch, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Button, IconButton } from '../../components/Button';
import { PressableScale } from '../../components/Pressables';
import { Card } from '../../components/Card';
import { CategoryPicker } from '../../components/CategoryPicker';
import { ChipGroup } from '../../components/Chips';
import { DateField } from '../../components/DateField';
import { InfoBanner, LoadingView } from '../../components/Misc';
import { Screen } from '../../components/Screen';
import { Sheet } from '../../components/Sheet';
import { TextField } from '../../components/TextField';
import { PAYMENT_METHODS, categoryLabel, requiresSubcategory } from '../../constants/categories';
import type { RootScreenProps } from '../../navigation/types';
import { buildRowsDetailed } from '../../ocr/rowBuilder';
import { parseReceipt } from '../../ocr/receiptParser';
import type { Confidence, FieldEvidence } from '../../ocr/types';
import { mappingRepository } from '../../repositories/mappingRepository';
import { transactionRepository } from '../../repositories/transactionRepository';
import { categorizeRemotely, remoteCategorizerConfigured } from '../../services/categorization/remoteCategorizer';
import { checkSpendingAlerts } from '../../services/notificationService';
import { deleteImage, keepImage } from '../../services/receiptImageStore';
import { buildDraft, draftItemCorrected, newItemKey, saveDraft, validateDraft, type DraftItem, type ReceiptDraft } from '../../services/receiptService';
import { useSignedIn } from '../../state/AppContext';
import { haptic } from '../../theme/haptics';
import { pressScale } from '../../theme/motion';
import { radius, spacing, type Palette } from '../../theme/theme';
import { todayKey } from '../../utils/dates';
import { formatINR, paiseToInput, parseAmountToPaise, type Paise } from '../../utils/money';

type Component = 'subtotalPaise' | 'taxPaise' | 'discountPaise' | 'chargesPaise';
const COMPONENTS: { key: Component; field: 'subtotal' | 'tax' | 'discount' | 'charges'; label: string }[] = [
  { key: 'subtotalPaise', field: 'subtotal', label: 'Subtotal' },
  { key: 'taxPaise', field: 'tax', label: 'Taxes' },
  { key: 'discountPaise', field: 'discount', label: 'Discount' },
  { key: 'chargesPaise', field: 'charges', label: 'Charges' },
];

/**
 * Review and correct OCR results before anything is saved (nothing is saved without
 * "Confirm & save"). Each detected value carries a confidence tag:
 *   AUTO   – read from a clear label and cross-checked
 *   VERIFY – read or inferred but not cross-checked
 *   ENTER  – not found or not reliable, left empty for the user
 *   EDITED – changed by the user
 */
export function ReceiptReviewScreen({ route, navigation }: RootScreenProps<'ReceiptReview'>) {
  const { ocr, imageUri, temporary } = route.params;
  const { db, user, notifyDataChanged, theme } = useSignedIn();
  const { colors } = theme;
  const [draft, setDraft] = useState<ReceiptDraft | null>(null);
  const [detectedParts, setDetectedParts] = useState<Record<Component, Paise | null> | null>(null);
  const [totalText, setTotalText] = useState('');
  const [partTexts, setPartTexts] = useState<Record<Component, string>>({ subtotalPaise: '', taxPaise: '', discountPaise: '', chargesPaise: '' });
  const [amountTexts, setAmountTexts] = useState<Record<string, string>>({});
  const [pickerFor, setPickerFor] = useState<string | null>(null); // item key or 'txn'
  const [keep, setKeep] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<string | null>(null);

  const detailed = useMemo(() => buildRowsDetailed(ocr.lines, ocr.width), [ocr.lines, ocr.width]);
  const rows = useMemo(() => detailed.map((r) => r.text), [detailed]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [mappings, known] = await Promise.all([mappingRepository.listAll(db, user.id), transactionRepository.receiptMerchants(db, user.id)]);
      const parsed = parseReceipt(rows, todayKey(), { rowHeights: detailed.map((r) => r.height) });
      const d = buildDraft(parsed, mappings, todayKey(), known);
      if (!alive) return;
      setDraft(d);
      const parts = { subtotalPaise: d.subtotalPaise, taxPaise: d.taxPaise, discountPaise: d.discountPaise, chargesPaise: d.chargesPaise };
      setDetectedParts(parts);
      setPartTexts({
        subtotalPaise: paiseToInput(parts.subtotalPaise),
        taxPaise: paiseToInput(parts.taxPaise),
        discountPaise: paiseToInput(parts.discountPaise),
        chargesPaise: paiseToInput(parts.chargesPaise),
      });
      setTotalText(paiseToInput(d.totalPaise));
      setAmountTexts(Object.fromEntries(d.items.map((i) => [i.key, i.amountPaise > 0 ? paiseToInput(i.amountPaise) : ''])));
      // Optional LLM pass for low-confidence item categories only (never blocks the
      // workflow, never touches amounts; the app works fully without it).
      const unsure = d.items.map((it, idx) => ({ it, idx })).filter(({ it }) => (it.suggestion?.confidence ?? 1) < 0.6);
      if (remoteCategorizerConfigured && unsure.length) {
        setAiStatus('Improving categories…');
        const res = await categorizeRemotely(d.merchant, unsure.map(({ it }) => it.name));
        if (!alive) return;
        setDraft((cur) => {
          if (!cur) return cur;
          const items = cur.items.map((it) => {
            const pos = unsure.findIndex((u) => u.it.key === it.key);
            const s = pos >= 0 ? res.get(pos) : undefined;
            if (!s || draftItemCorrected(it)) return it;
            return { ...it, categoryId: s.categoryId, subcategoryId: s.subcategoryId, suggestion: s, detected: it.detected && { ...it.detected, categoryId: s.categoryId, subcategoryId: s.subcategoryId } };
          });
          return { ...cur, items };
        });
        setAiStatus(res.size ? `AI suggested categories for ${res.size} item${res.size === 1 ? '' : 's'}` : null);
      }
    })().catch((e) => setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [db, rows, detailed, user.id]);

  // Leaving without saving discards the temporary photo (after confirmation).
  // `saving` is true while the confirmed receipt is being saved, which lifts the guard
  // before we navigate away programmatically.
  // (Discard dispatches the blocked action directly, which bypasses the guard.)
  usePreventRemove(!saving, ({ data }) => {
    Alert.alert('Discard this receipt?', 'Nothing has been saved yet.', [
      { text: 'Keep reviewing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          if (temporary) deleteImage(imageUri);
          navigation.dispatch(data.action);
        },
      },
    ]);
  });

  if (!draft || !detectedParts) return <LoadingView label="Extracting receipt details…" />;

  const update = (patch: Partial<ReceiptDraft>) => setDraft({ ...draft, ...patch });
  const updateItem = (key: string, patch: Partial<DraftItem>) =>
    setDraft({ ...draft, items: draft.items.map((i) => (i.key === key ? { ...i, ...patch } : i)) });
  const removeItem = (key: string) => setDraft({ ...draft, items: draft.items.filter((i) => i.key !== key) });
  const addItem = () => {
    const key = newItemKey();
    setDraft({
      ...draft,
      items: [
        ...draft.items,
        { key, name: '', amountPaise: 0, quantity: null, unitPricePaise: null, categoryId: draft.categoryId, subcategoryId: draft.subcategoryId, suggestion: null, detected: null, confidence: null, flags: [] },
      ],
    });
    setAmountTexts((a) => ({ ...a, [key]: '' }));
  };
  const setTotal = (paise: Paise | null) => {
    setTotalText(paiseToInput(paise));
    update({ totalPaise: paise });
  };

  const itemsSum = draft.items.reduce((s, i) => s + (i.amountPaise || 0), 0);
  const totalEdited = draft.detected.totalPaise !== draft.totalPaise;
  const merchantEdited = draft.merchant !== (draft.detected.merchant ?? '');
  const dateEdited = draft.date !== draft.detected.date;
  // Gap between the total and the items after applying the bill's own breakdown
  // (tax unless already included in prices, charges, discount, round-off).
  const adjustments =
    (draft.taxInclusive ? 0 : draft.taxPaise ?? 0) + (draft.chargesPaise ?? 0) - (draft.discountPaise ?? 0) + (draft.roundOffPaise ?? 0);
  const diff = draft.totalPaise ? draft.totalPaise - itemsSum - adjustments : 0;

  const save = async () => {
    const err = validateDraft(draft) ?? (requiresSubcategory(draft.categoryId) && !draft.subcategoryId ? 'Choose a subcategory for the transaction' : null);
    if (err) {
      setError(err);
      return;
    }
    setSaving(true);
    setError(null);
    let kept: string | null = null;
    try {
      if (keep) kept = await keepImage(imageUri);
      await saveDraft(db, user.id, draft, kept);
      if (temporary) deleteImage(imageUri);
      notifyDataChanged();
      haptic.success();
      const alerts = await checkSpendingAlerts(db, user.id);
      navigation.navigate('Main', { screen: 'Home' });
      Alert.alert('Receipt saved', `${draft.merchant} · ${formatINR(draft.totalPaise!)} added to your expenses.${alerts.length ? `\n\n${alerts[0].title}: ${alerts[0].body}` : ''}`);
    } catch (e) {
      if (kept) deleteImage(kept);
      setError((e as Error).message);
      setSaving(false);
    }
  };

  const f = draft.fields;
  return (
    <Screen
      footer={
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <Button title="Discard" kind="ghost" onPress={() => navigation.goBack()} style={{ flex: 1 }} />
          <Button title="Confirm & save" icon="check" onPress={save} loading={saving} style={{ flex: 2 }} />
        </View>
      }
    >
      <View style={styles.top}>
        <Image source={{ uri: imageUri }} style={[styles.thumb, { borderColor: colors.border }]} resizeMode="cover" />
        <View style={{ flex: 1, marginLeft: spacing.md }}>
          <AppText variant="h2">Review receipt</AppText>
          <AppText variant="small" tone="muted">
            {ocr.lines.length} text lines recognised in {(ocr.durationMs / 1000).toFixed(1)}s{ocr.enhanced ? ' (contrast-enhanced)' : ''}. Nothing is saved until you confirm.
          </AppText>
        </View>
      </View>
      <View style={[styles.legend, { marginBottom: spacing.md }]}>
        {(['high', 'medium', 'low'] as Confidence[]).map((c) => (
          <View key={c} style={styles.legendItem}>
            <ConfidenceTag confidence={c} colors={colors} />
            <AppText variant="caption" tone="muted">
              {{ high: 'read & checked', medium: 'please verify', low: 'enter manually' }[c]}
            </AppText>
          </View>
        ))}
        <View style={styles.legendItem}>
          <Tag text="EDITED" bg={colors.infoSoft} fg={colors.info} />
          <AppText variant="caption" tone="muted">
            changed by you
          </AppText>
        </View>
      </View>

      {ocr.warnings.map((w) => (
        <InfoBanner key={w} tone="warning" icon="camera" text={w} />
      ))}
      {draft.notes.map((n) => (
        <InfoBanner key={n} tone="info" icon="info" text={n} />
      ))}
      {aiStatus ? <InfoBanner tone="positive" icon="cpu" text={aiStatus} /> : null}
      {error ? <InfoBanner tone="danger" icon="alert-circle" text={error} /> : null}

      <Card style={{ marginBottom: spacing.lg }}>
        <FieldTag edited={merchantEdited} ev={f.merchant} filled={!!draft.detected.merchant} />
        <TextField label="Merchant" value={draft.merchant} onChangeText={(v) => update({ merchant: v })} edited={merchantEdited} placeholder="Store name" hint={merchantEdited ? undefined : f.merchant.evidence} />
        <FieldTag edited={dateEdited} ev={f.date} filled={!!draft.detected.date} />
        <DateField label="Date" value={draft.date} onChange={(d) => update({ date: d })} maximumDate={todayKey()} />
        <FieldTag edited={totalEdited} ev={f.total} filled={draft.detected.totalPaise !== null} />
        <TextField
          label="Total paid"
          prefix="₹"
          keyboardType="decimal-pad"
          value={totalText}
          edited={totalEdited}
          onChangeText={(v) => {
            setTotalText(v);
            update({ totalPaise: parseAmountToPaise(v) });
          }}
          hint={totalEdited ? `Detected: ${draft.detected.totalPaise !== null ? formatINR(draft.detected.totalPaise) : 'none'}` : f.total.evidence}
          style={{ fontSize: 20, fontWeight: '700' }}
        />
        {draft.totalPaise === null && draft.suggestedTotalPaise ? (
          <PressableScale accessibilityRole="button" onPress={() => setTotal(draft.suggestedTotalPaise)} scaleTo={pressScale.card} style={[styles.suggest, { borderColor: colors.warning, backgroundColor: colors.warningSoft }]}>
            <Feather name="corner-down-right" size={14} color={colors.warning} />
            <AppText variant="small" style={{ flex: 1, marginLeft: 6, color: colors.warning, fontWeight: '600' }}>
              Use {formatINR(draft.suggestedTotalPaise)} (sum of the items) – only if it matches the receipt
            </AppText>
          </PressableScale>
        ) : null}

        <AppText variant="caption" tone="muted" style={{ marginTop: spacing.sm, marginBottom: 6 }}>
          BILL BREAKDOWN{draft.taxInclusive ? ' · TAXES INCLUDED IN PRICES' : ''}
        </AppText>
        <View style={styles.grid}>
          {COMPONENTS.map((c) => {
            const edited = draft[c.key] !== detectedParts[c.key];
            return (
              <View key={c.key} style={styles.gridCell}>
                <FieldTag edited={edited} ev={f[c.field]} filled={detectedParts[c.key] !== null} compact />
                <TextField
                  label={c.label + (c.key === 'taxPaise' && draft.taxInclusive ? ' (incl.)' : '')}
                  prefix={c.key === 'discountPaise' ? '−₹' : '₹'}
                  keyboardType="decimal-pad"
                  value={partTexts[c.key]}
                  edited={edited}
                  placeholder="—"
                  onChangeText={(v) => {
                    setPartTexts((p) => ({ ...p, [c.key]: v }));
                    update({ [c.key]: v.trim() ? parseAmountToPaise(v) : null } as Partial<ReceiptDraft>);
                  }}
                />
              </View>
            );
          })}
        </View>
        {draft.roundOffPaise ? (
          <AppText variant="caption" tone="muted" style={{ marginTop: -4 }}>
            Round-off on the bill: {draft.roundOffPaise > 0 ? '+' : '−'}
            {formatINR(Math.abs(draft.roundOffPaise))}
          </AppText>
        ) : null}

        <AppText variant="caption" tone="muted" style={{ marginTop: spacing.md, marginBottom: 6 }}>
          PAID WITH{draft.paymentDetected ? '' : ' · NOT PRINTED ON THE RECEIPT, PLEASE CHOOSE'}
        </AppText>
        <ChipGroup options={PAYMENT_METHODS} value={draft.paymentMethod} onChange={(m) => update({ paymentMethod: m, paymentDetected: true })} />
        <PressableScale accessibilityRole="button" onPress={() => setPickerFor('txn')} scaleTo={pressScale.card} style={[styles.catRow, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          <View style={{ flex: 1 }}>
            <AppText variant="caption" tone="muted">
              TRANSACTION CATEGORY
            </AppText>
            <AppText variant="bodyStrong">{categoryLabel(draft.categoryId, draft.subcategoryId)}</AppText>
          </View>
          <Feather name="edit-2" size={16} color={colors.primary} />
        </PressableScale>
        <AppText variant="caption" tone="faint" style={{ marginTop: 4 }}>
          Analytics use each item’s own category; this is the label shown in your history.
        </AppText>
      </Card>

      <View style={styles.itemsHead}>
        <AppText variant="h3">Items ({draft.items.length})</AppText>
        <AppText variant="small" tone={diff !== 0 && draft.items.length ? 'warning' : 'muted'}>
          Items total {formatINR(itemsSum)}
        </AppText>
      </View>
      <AppText variant="caption" tone="muted" style={{ marginBottom: spacing.sm }}>
        {f.items.evidence}
      </AppText>
      {draft.items.length && draft.totalPaise && diff !== 0 ? (
        <AppText variant="small" tone="muted" style={{ marginBottom: spacing.sm }}>
          {diff > 0
            ? `${formatINR(diff)} of the total is not explained by the items and the breakdown (missed items or unlisted tax/charges?).`
            : `The items and breakdown come to ${formatINR(-diff)} more than the total (unlisted discount or a misread price?).`}
        </AppText>
      ) : null}

      {draft.items.map((it) => {
        const corrected = draftItemCorrected(it);
        const catChanged = it.detected && (it.categoryId !== it.detected.categoryId || it.subcategoryId !== it.detected.subcategoryId);
        return (
          <Card key={it.key} style={[styles.itemCard, corrected && { borderColor: colors.info, borderWidth: 1 }]}>
            <View style={styles.itemHead}>
              {!it.detected ? (
                <Tag text="ADDED" bg={colors.primarySoft} fg={colors.primary} />
              ) : corrected ? (
                <Tag text="EDITED" bg={colors.infoSoft} fg={colors.info} />
              ) : (
                <ConfidenceTag confidence={it.amountPaise > 0 ? it.confidence ?? 'medium' : 'low'} colors={colors} />
              )}
              {it.quantity ? (
                <AppText variant="caption" tone="muted" style={{ marginLeft: spacing.sm }}>
                  Qty {it.quantity}
                  {it.unitPricePaise ? ` × ${formatINR(it.unitPricePaise)}` : ''}
                </AppText>
              ) : null}
              <View style={{ flex: 1 }} />
              <IconButton icon="trash-2" label={`Remove ${it.name || 'item'}`} onPress={() => removeItem(it.key)} />
            </View>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <View style={{ flex: 3 }}>
                <TextField value={it.name} onChangeText={(v) => updateItem(it.key, { name: v })} placeholder="Item name" edited={!!it.detected && it.name !== it.detected.name} />
              </View>
              <View style={{ flex: 2 }}>
                <TextField
                  prefix="₹"
                  keyboardType="decimal-pad"
                  value={amountTexts[it.key] ?? ''}
                  placeholder="Enter"
                  edited={!!it.detected && it.amountPaise !== it.detected.amountPaise}
                  onChangeText={(v) => {
                    setAmountTexts((a) => ({ ...a, [it.key]: v }));
                    updateItem(it.key, { amountPaise: parseAmountToPaise(v) ?? 0 });
                  }}
                />
              </View>
            </View>
            {!corrected && it.flags.length ? (
              <View style={{ marginTop: -6, marginBottom: 4 }}>
                {it.flags.map((fl) => (
                  <AppText key={fl} variant="caption" style={{ color: colors.warning }}>
                    ⚠ {fl}
                  </AppText>
                ))}
              </View>
            ) : null}
            <PressableScale accessibilityRole="button" onPress={() => setPickerFor(it.key)} scaleTo={pressScale.row} dimTo={0.7} style={[styles.itemCat, { backgroundColor: colors.surfaceAlt }]}>
              <View style={[styles.dot, { backgroundColor: colors.category[it.categoryId] }]} />
              <AppText variant="small" style={{ flex: 1, fontWeight: '600', color: catChanged ? colors.info : colors.text }}>
                {categoryLabel(it.categoryId, it.subcategoryId)}
              </AppText>
              {it.suggestion && !catChanged ? (
                <AppText variant="caption" tone={it.suggestion.confidence < 0.5 ? 'warning' : 'faint'}>
                  {it.suggestion.confidence < 0.5 ? 'Low confidence · check' : suggestionText(it.suggestion.source)}
                </AppText>
              ) : null}
              <Feather name="chevron-down" size={16} color={colors.textMuted} style={{ marginLeft: 6 }} />
            </PressableScale>
          </Card>
        );
      })}
      <Button title="Add missing item" kind="secondary" icon="plus" onPress={addItem} />

      <Card style={{ marginTop: spacing.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <AppText variant="bodyStrong">Keep receipt image</AppText>
            <AppText variant="small" tone="muted">
              Off: the photo is deleted after saving.
            </AppText>
          </View>
          <Switch value={keep} onValueChange={setKeep} trackColor={{ true: colors.primary, false: colors.border }} thumbColor="#fff" />
        </View>
      </Card>

      <Pressable accessibilityRole="button" onPress={() => setShowRaw((s) => !s)} style={styles.rawToggle}>
        <AppText variant="small" tone="primary" style={{ fontWeight: '600' }}>
          {showRaw ? 'Hide recognised text' : 'View recognised text'}
        </AppText>
      </Pressable>
      {showRaw ? (
        <Card style={{ backgroundColor: colors.surfaceAlt }}>
          <AppText selectable style={{ fontFamily: 'monospace', fontSize: 12 }}>
            {rows.join('\n')}
          </AppText>
        </Card>
      ) : null}

      <Sheet visible={pickerFor !== null} onClose={() => setPickerFor(null)}>
        <AppText variant="h2" style={{ marginBottom: spacing.md }}>
          {pickerFor === 'txn' ? 'Transaction category' : `Category for ${draft.items.find((i) => i.key === pickerFor)?.name || 'item'}`}
        </AppText>
        {pickerFor ? (
          <CategoryPicker
            categoryId={pickerFor === 'txn' ? draft.categoryId : draft.items.find((i) => i.key === pickerFor)?.categoryId ?? null}
            subcategoryId={pickerFor === 'txn' ? draft.subcategoryId : draft.items.find((i) => i.key === pickerFor)?.subcategoryId ?? null}
            onChange={(c, s) => (pickerFor === 'txn' ? update({ categoryId: c, subcategoryId: s }) : updateItem(pickerFor, { categoryId: c, subcategoryId: s }))}
          />
        ) : null}
        <Button title="Done" onPress={() => setPickerFor(null)} style={{ marginTop: spacing.md }} />
      </Sheet>
    </Screen>
  );
}

function suggestionText(source: string): string {
  return { learned: 'From your corrections', merchant: 'From store type', keyword: 'From item name', merchant_hint: 'From store type', llm: 'AI suggestion', default: 'Default' }[source] ?? '';
}

function Tag({ text, bg, fg }: { text: string; bg: string; fg: string }) {
  return (
    <View style={{ backgroundColor: bg, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, marginRight: 4 }}>
      <AppText style={{ color: fg, fontSize: 10, fontWeight: '700', letterSpacing: 0.5 }}>{text}</AppText>
    </View>
  );
}

function ConfidenceTag({ confidence, colors }: { confidence: Confidence; colors: Palette }) {
  if (confidence === 'high') return <Tag text="AUTO" bg={colors.positiveSoft} fg={colors.positive} />;
  if (confidence === 'medium') return <Tag text="VERIFY" bg={colors.warningSoft} fg={colors.warning} />;
  return <Tag text="ENTER" bg={colors.dangerSoft} fg={colors.danger} />;
}

function FieldTag({ edited, ev, filled, compact }: { edited: boolean; ev: FieldEvidence; filled: boolean; compact?: boolean }) {
  const { colors } = useSignedIn().theme;
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginBottom: compact ? -16 : -18, zIndex: 1 }}>
      {edited ? <Tag text="EDITED" bg={colors.infoSoft} fg={colors.info} /> : <ConfidenceTag confidence={filled ? ev.confidence : 'low'} colors={colors} />}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', marginBottom: spacing.md },
  thumb: { width: 72, height: 96, borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth },
  legend: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', rowGap: 6 },
  legendItem: { flexDirection: 'row', alignItems: 'center', marginRight: spacing.md },
  suggest: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: radius.sm, padding: spacing.sm, marginTop: -4, marginBottom: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -spacing.xs },
  gridCell: { width: '50%', paddingHorizontal: spacing.xs },
  catRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.sm },
  itemsHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 },
  itemCard: { marginBottom: spacing.md, paddingBottom: spacing.sm },
  itemHead: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm },
  itemCat: { flexDirection: 'row', alignItems: 'center', marginTop: -4, paddingVertical: 8, paddingHorizontal: spacing.md, borderRadius: radius.sm },
  dot: { width: 10, height: 10, borderRadius: 5, marginRight: spacing.sm },
  rawToggle: { alignSelf: 'center', paddingVertical: spacing.lg },
});
