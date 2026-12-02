import { Feather } from '@expo/vector-icons';
import { usePreventRemove } from '@react-navigation/native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, Modal, Pressable, StyleSheet, Switch, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Button, IconButton } from '../../components/Button';
import { Card } from '../../components/Card';
import { CategoryPicker } from '../../components/CategoryPicker';
import { ChipGroup } from '../../components/Chips';
import { DateField } from '../../components/DateField';
import { InfoBanner, LoadingView } from '../../components/Misc';
import { Screen } from '../../components/Screen';
import { TextField } from '../../components/TextField';
import { PAYMENT_METHODS, categoryLabel, requiresSubcategory } from '../../constants/categories';
import type { RootScreenProps } from '../../navigation/types';
import { buildRows } from '../../ocr/rowBuilder';
import { parseReceipt } from '../../ocr/receiptParser';
import { mappingRepository } from '../../repositories/mappingRepository';
import { categorizeRemotely, remoteCategorizerConfigured } from '../../services/categorization/remoteCategorizer';
import { checkBudgetAlerts } from '../../services/notificationService';
import { deleteImage, keepImage } from '../../services/receiptImageStore';
import { buildDraft, draftItemCorrected, newItemKey, saveDraft, validateDraft, type DraftItem, type ReceiptDraft } from '../../services/receiptService';
import { useSignedIn } from '../../state/AppContext';
import { radius, spacing } from '../../theme/theme';
import { todayKey } from '../../utils/dates';
import { formatINR, paiseToInput, parseAmountToPaise } from '../../utils/money';

/**
 * Review and correct OCR results before anything is saved. Auto-detected values are
 * marked "Auto"; values the user changed are marked "Edited" (blue outline).
 */
export function ReceiptReviewScreen({ route, navigation }: RootScreenProps<'ReceiptReview'>) {
  const { ocr, imageUri, temporary } = route.params;
  const { db, user, notifyDataChanged, theme } = useSignedIn();
  const { colors } = theme;
  const [draft, setDraft] = useState<ReceiptDraft | null>(null);
  const [totalText, setTotalText] = useState('');
  const [amountTexts, setAmountTexts] = useState<Record<string, string>>({});
  const [pickerFor, setPickerFor] = useState<string | null>(null); // item key or 'txn'
  const [keep, setKeep] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<string | null>(null);
  const finished = useRef(false);

  const rows = useMemo(() => buildRows(ocr.lines), [ocr.lines]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const mappings = await mappingRepository.listAll(db, user.id);
      const parsed = parseReceipt(rows, todayKey());
      const d = buildDraft(parsed, mappings);
      if (!alive) return;
      setDraft(d);
      setTotalText(paiseToInput(d.totalPaise));
      setAmountTexts(Object.fromEntries(d.items.map((i) => [i.key, paiseToInput(i.amountPaise)])));
      // Optional LLM pass for low-confidence items only (never blocks the workflow).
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
  }, [db, rows, user.id]);

  // Leaving without saving discards the temporary photo (after confirmation).
  // `saving` is true while the confirmed receipt is being saved, which lifts the guard
  // before we navigate away programmatically.
  usePreventRemove(!finished.current && !saving, ({ data }) => {
    Alert.alert('Discard this receipt?', 'Nothing has been saved yet.', [
      { text: 'Keep reviewing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          finished.current = true;
          if (temporary) deleteImage(imageUri);
          navigation.dispatch(data.action);
        },
      },
    ]);
  });

  if (!draft) return <LoadingView label="Extracting receipt details…" />;

  const update = (patch: Partial<ReceiptDraft>) => setDraft({ ...draft, ...patch });
  const updateItem = (key: string, patch: Partial<DraftItem>) =>
    setDraft({ ...draft, items: draft.items.map((i) => (i.key === key ? { ...i, ...patch } : i)) });
  const removeItem = (key: string) => setDraft({ ...draft, items: draft.items.filter((i) => i.key !== key) });
  const addItem = () => {
    const key = newItemKey();
    setDraft({
      ...draft,
      items: [...draft.items, { key, name: '', amountPaise: 0, quantity: null, unitPricePaise: null, categoryId: draft.categoryId, subcategoryId: draft.subcategoryId, suggestion: null, detected: null }],
    });
    setAmountTexts((a) => ({ ...a, [key]: '' }));
  };

  const itemsSum = draft.items.reduce((s, i) => s + (i.amountPaise || 0), 0);
  const totalEdited = draft.detected.totalPaise !== draft.totalPaise;
  const diff = draft.totalPaise ? draft.totalPaise - itemsSum : 0;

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
      finished.current = true;
      if (temporary) deleteImage(imageUri);
      notifyDataChanged();
      const alerts = await checkBudgetAlerts(db, user.id);
      navigation.navigate('Main', { screen: 'Home' });
      Alert.alert('Receipt saved', `${draft.merchant} · ${formatINR(draft.totalPaise!)} added to your expenses.${alerts.length ? `\n\n${alerts[0].title}: ${alerts[0].body}` : ''}`);
    } catch (e) {
      if (kept) deleteImage(kept);
      setError((e as Error).message);
      setSaving(false);
    }
  };

  const sourceLabel = {
    labelled: 'Read from the "Total" line',
    computed: 'Calculated from subtotal, tax and discount',
    items_sum: 'Sum of the items (no total line found)',
    largest_amount: 'Largest amount on the receipt – please check',
    none: 'Not found – please enter it',
  };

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
            {ocr.lines.length} text lines recognised in {(ocr.durationMs / 1000).toFixed(1)}s{ocr.enhanced ? ' (contrast-enhanced)' : ''}. Check and correct before saving.
          </AppText>
          <View style={styles.legend}>
            <Tag text="AUTO" bg={colors.surfaceAlt} fg={colors.textMuted} />
            <AppText variant="caption" tone="muted" style={{ marginRight: spacing.md }}>
              detected
            </AppText>
            <Tag text="EDITED" bg={colors.infoSoft} fg={colors.info} />
            <AppText variant="caption" tone="muted">
              changed by you
            </AppText>
          </View>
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
        <FieldTag edited={draft.merchant !== (draft.detected.merchant ?? '')} detected={!!draft.detected.merchant} />
        <TextField label="Merchant" value={draft.merchant} onChangeText={(v) => update({ merchant: v })} edited={draft.merchant !== (draft.detected.merchant ?? '')} placeholder="Store name" />
        <FieldTag edited={draft.date !== draft.detected.date} detected={!!draft.detected.date} />
        <DateField label="Date" value={draft.date} onChange={(d) => update({ date: d })} maximumDate={todayKey()} />
        <FieldTag edited={totalEdited} detected={draft.detected.totalPaise !== null} />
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
          hint={totalEdited ? `Detected: ${draft.detected.totalPaise !== null ? formatINR(draft.detected.totalPaise) : 'none'}` : sourceLabel[draft.totalSource]}
          style={{ fontSize: 20, fontWeight: '700' }}
        />
        {draft.subtotalPaise || draft.taxPaise || draft.discountPaise ? (
          <AppText variant="small" tone="muted" style={{ marginTop: -4, marginBottom: spacing.sm }}>
            {[
              draft.subtotalPaise ? `Subtotal ${formatINR(draft.subtotalPaise)}` : null,
              draft.taxPaise ? `Tax ${formatINR(draft.taxPaise)}` : null,
              draft.discountPaise ? `Discount −${formatINR(draft.discountPaise)}` : null,
            ].filter(Boolean).join('  ·  ')}
          </AppText>
        ) : null}
        <AppText variant="caption" tone="muted" style={{ marginBottom: 6 }}>
          PAID WITH
        </AppText>
        <ChipGroup options={PAYMENT_METHODS} value={draft.paymentMethod} onChange={(m) => update({ paymentMethod: m })} />
        <Pressable accessibilityRole="button" onPress={() => setPickerFor('txn')} style={[styles.catRow, { borderColor: colors.border }]}>
          <View style={{ flex: 1 }}>
            <AppText variant="caption" tone="muted">
              TRANSACTION CATEGORY
            </AppText>
            <AppText variant="bodyStrong">{categoryLabel(draft.categoryId, draft.subcategoryId)}</AppText>
          </View>
          <Feather name="edit-2" size={16} color={colors.primary} />
        </Pressable>
        <AppText variant="caption" tone="faint" style={{ marginTop: 4 }}>
          Analytics use each item's own category; this is the label shown in your history.
        </AppText>
      </Card>

      <View style={styles.itemsHead}>
        <AppText variant="h3">Items ({draft.items.length})</AppText>
        <AppText variant="small" tone={diff !== 0 && draft.items.length ? 'warning' : 'muted'}>
          Items total {formatINR(itemsSum)}
        </AppText>
      </View>
      {draft.items.length && draft.totalPaise && diff !== 0 ? (
        <AppText variant="small" tone="muted" style={{ marginBottom: spacing.sm }}>
          {diff > 0 ? `${formatINR(diff)} of the total is not in the items (tax, charges or missed items).` : `Items exceed the total by ${formatINR(-diff)} (discounts or a misread price).`}
        </AppText>
      ) : null}

      {draft.items.map((it) => {
        const corrected = draftItemCorrected(it);
        const catChanged = it.detected && (it.categoryId !== it.detected.categoryId || it.subcategoryId !== it.detected.subcategoryId);
        return (
          <Card key={it.key} style={[styles.itemCard, corrected && { borderColor: colors.info, borderWidth: 1 }]}>
            <View style={styles.itemHead}>
              {it.detected ? (corrected ? <Tag text="EDITED" bg={colors.infoSoft} fg={colors.info} /> : <Tag text="AUTO" bg={colors.surfaceAlt} fg={colors.textMuted} />) : <Tag text="ADDED" bg={colors.primarySoft} fg={colors.primary} />}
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
                  placeholder="0"
                  edited={!!it.detected && it.amountPaise !== it.detected.amountPaise}
                  onChangeText={(v) => {
                    setAmountTexts((a) => ({ ...a, [it.key]: v }));
                    updateItem(it.key, { amountPaise: parseAmountToPaise(v) ?? 0 });
                  }}
                />
              </View>
            </View>
            <Pressable accessibilityRole="button" onPress={() => setPickerFor(it.key)} style={styles.itemCat}>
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
            </Pressable>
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

      <Modal visible={pickerFor !== null} transparent animationType="slide" onRequestClose={() => setPickerFor(null)} statusBarTranslucent>
        <View style={[styles.backdrop, { backgroundColor: colors.overlay }]}>
          <View style={[styles.sheet, { backgroundColor: colors.background }]}>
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
          </View>
        </View>
      </Modal>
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

function FieldTag({ edited, detected }: { edited: boolean; detected: boolean }) {
  const { colors } = useSignedIn().theme;
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginBottom: -18, zIndex: 1 }}>
      {edited ? <Tag text="EDITED" bg={colors.infoSoft} fg={colors.info} /> : detected ? <Tag text="AUTO" bg={colors.surfaceAlt} fg={colors.textMuted} /> : <Tag text="NOT FOUND" bg={colors.warningSoft} fg={colors.warning} />}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', marginBottom: spacing.lg },
  thumb: { width: 72, height: 96, borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth },
  legend: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm, flexWrap: 'wrap' },
  catRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.sm },
  itemsHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm },
  itemCard: { marginBottom: spacing.md, paddingBottom: spacing.sm },
  itemHead: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm },
  itemCat: { flexDirection: 'row', alignItems: 'center', marginTop: -4, paddingVertical: 6 },
  dot: { width: 10, height: 10, borderRadius: 5, marginRight: spacing.sm },
  rawToggle: { alignSelf: 'center', paddingVertical: spacing.lg },
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: spacing.xl, paddingBottom: spacing.xxxl },
});
