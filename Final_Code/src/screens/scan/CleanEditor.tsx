import { Feather } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { applyErase, prepareForEdit, type EditableImage, type EraseStroke } from '../../../modules/receipt-ocr';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { InfoBanner } from '../../components/Misc';
import { PressableScale } from '../../components/Pressables';
import { useSignedIn } from '../../state/AppContext';
import { haptic } from '../../theme/haptics';
import { pressScale } from '../../theme/motion';
import { radius, spacing } from '../../theme/theme';

/** Brush widths as a fraction of the image width. */
const BRUSHES = [
  { id: 's', label: 'Small', width: 0.015 },
  { id: 'm', label: 'Medium', width: 0.03 },
  { id: 'l', label: 'Large', width: 0.06 },
] as const;

/** Minimum distance (fraction of the image width) between recorded points, to keep strokes light. */
const MIN_STEP = 0.003;

export interface CleanResult {
  /** the prepared upright copy of the original that strokes apply to */
  base: EditableImage;
  /** the cleaned image (null when there are no strokes) */
  cleaned: EditableImage | null;
  strokes: EraseStroke[];
}

/**
 * Receipt "Clean" tool: paint over smudges, stamps, handwriting or background clutter
 * with a white eraser before OCR.
 *
 * Non-destructive: the original photo is never modified. The editor works on an upright,
 * size-limited copy (≤ 2400 px, the same size OCR reads), keeps the strokes as data
 * (normalised 0..1 coordinates, so they are independent of screen size), and draws them
 * on screen as a white overlay. "Apply" renders the strokes natively onto a fresh copy;
 * that file is what OCR reads. Undo, redo and reset only change the stroke list; re-opening
 * the editor restores the previous strokes over the untouched base image.
 */
export function CleanEditor({
  visible,
  photo,
  initial,
  onCancel,
  onDone,
}: {
  visible: boolean;
  photo: string;
  /** previous session (same photo) to continue editing */
  initial: CleanResult | null;
  onCancel: () => void;
  onDone: (r: CleanResult) => void;
}) {
  const { colors } = useSignedIn().theme;
  const [base, setBase] = useState<EditableImage | null>(initial?.base ?? null);
  const [error, setError] = useState<string | null>(null);
  const [strokes, setStrokes] = useState<EraseStroke[]>(initial?.strokes ?? []);
  const [redo, setRedo] = useState<EraseStroke[]>([]);
  const [current, setCurrent] = useState<EraseStroke | null>(null);
  const [brush, setBrush] = useState<(typeof BRUSHES)[number]['id']>('m');
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [busy, setBusy] = useState(false);
  const live = useRef<EraseStroke | null>(null);

  useEffect(() => {
    if (!visible || base) return;
    let cancelled = false;
    prepareForEdit(photo)
      .then((b) => !cancelled && setBase(b))
      .catch((e) => !cancelled && setError((e as Error).message));
    return () => {
      cancelled = true;
    };
  }, [visible, photo, base]);

  // Image rect inside the editing area ("contain" fit).
  const fit = (() => {
    if (!base || !box.w || !box.h) return null;
    const s = Math.min(box.w / base.width, box.h / base.height);
    const w = base.width * s;
    const h = base.height * s;
    return { w, h, x: (box.w - w) / 2, y: (box.h - h) / 2 };
  })();

  const brushWidth = BRUSHES.find((b) => b.id === brush)!.width;
  const toPoint = (x: number, y: number) => (fit ? [Math.min(1, Math.max(0, x / fit.w)), Math.min(1, Math.max(0, y / fit.h))] : null);

  const start = (x: number, y: number) => {
    const p = toPoint(x, y);
    if (!p) return;
    live.current = { points: p, width: brushWidth };
    setCurrent(live.current);
  };
  const move = (x: number, y: number) => {
    const s = live.current;
    const p = toPoint(x, y);
    if (!s || !p || !fit) return;
    const n = s.points.length;
    const dx = p[0] - s.points[n - 2];
    const dy = (p[1] - s.points[n - 1]) * (fit.h / fit.w);
    if (Math.hypot(dx, dy) < MIN_STEP) return;
    live.current = { ...s, points: [...s.points, p[0], p[1]] };
    setCurrent(live.current);
  };
  const end = () => {
    const s = live.current;
    live.current = null;
    setCurrent(null);
    if (!s) return;
    setStrokes((list) => [...list, s]);
    setRedo([]);
  };

  const undo = () => {
    if (!strokes.length) return;
    haptic.select();
    setRedo((r) => [...r, strokes[strokes.length - 1]]);
    setStrokes((l) => l.slice(0, -1));
  };
  const redoOne = () => {
    if (!redo.length) return;
    haptic.select();
    setStrokes((l) => [...l, redo[redo.length - 1]]);
    setRedo((r) => r.slice(0, -1));
  };
  const reset = () => {
    if (!strokes.length) return;
    haptic.warning();
    setRedo([]);
    setStrokes([]);
  };

  const apply = async () => {
    if (!base) return;
    if (!strokes.length) {
      onDone({ base, cleaned: null, strokes: [] });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const cleaned = await applyErase(base.uri, strokes);
      haptic.success();
      onDone({ base, cleaned, strokes });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const renderStroke = (s: EraseStroke, key: string | number) => {
    if (!fit) return null;
    const sw = s.width * fit.w;
    if (s.points.length < 4) return <Circle key={key} cx={s.points[0] * fit.w} cy={s.points[1] * fit.h} r={sw / 2} fill="#FFFFFF" />;
    const pts: string[] = [];
    for (let i = 0; i + 1 < s.points.length; i += 2) pts.push(`${s.points[i] * fit.w},${s.points[i + 1] * fit.h}`);
    return <Polyline key={key} points={pts.join(' ')} stroke="#FFFFFF" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none" />;
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onCancel} statusBarTranslucent>
      <SafeAreaView style={[styles.root, { backgroundColor: '#0B0F0D' }]}>
        <View style={styles.header}>
          <PressableScale accessibilityRole="button" accessibilityLabel="Cancel cleaning" onPress={onCancel} scaleTo={pressScale.icon} style={styles.headerBtn}>
            <Feather name="x" size={22} color="#fff" />
          </PressableScale>
          <AppText variant="h3" style={{ color: '#fff', flex: 1, textAlign: 'center' }}>
            Clean receipt
          </AppText>
          <View style={styles.headerBtn} />
        </View>
        <AppText variant="small" style={{ color: '#C9D2CD', textAlign: 'center', paddingHorizontal: spacing.lg }}>
          Paint over smudges, stamps or handwriting. The text reader will see white there. Your original photo is kept.
        </AppText>

        <View style={styles.canvasArea} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
          {!base ? (
            error ? null : <ActivityIndicator color="#fff" />
          ) : fit ? (
            <View
              style={{ position: 'absolute', left: fit.x, top: fit.y, width: fit.w, height: fit.h }}
              onStartShouldSetResponder={() => true}
              onMoveShouldSetResponder={() => true}
              onResponderTerminationRequest={() => false}
              onResponderGrant={(e) => start(e.nativeEvent.locationX, e.nativeEvent.locationY)}
              onResponderMove={(e) => move(e.nativeEvent.locationX, e.nativeEvent.locationY)}
              onResponderRelease={end}
              onResponderTerminate={end}
              accessibilityLabel="Receipt image. Drag to erase."
            >
              <Image source={{ uri: base.uri }} style={StyleSheet.absoluteFill} resizeMode="stretch" pointerEvents="none" />
              <Svg width={fit.w} height={fit.h} style={StyleSheet.absoluteFill} pointerEvents="none">
                {strokes.map((s, i) => renderStroke(s, i))}
                {current ? renderStroke(current, 'live') : null}
              </Svg>
            </View>
          ) : null}
        </View>

        <View style={styles.controls}>
          {error ? <InfoBanner tone="danger" icon="alert-circle" text={error} /> : null}
          <View style={styles.row}>
            {BRUSHES.map((b) => {
              const selected = brush === b.id;
              return (
                <PressableScale
                  key={b.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${b.label} brush`}
                  accessibilityState={{ selected }}
                  onPress={() => {
                    haptic.select();
                    setBrush(b.id);
                  }}
                  scaleTo={pressScale.button}
                  style={[styles.brush, { borderColor: selected ? colors.primary : 'rgba(255,255,255,0.2)', backgroundColor: selected ? 'rgba(124,194,163,0.18)' : 'transparent' }]}
                >
                  <View style={{ width: 6 + b.width * 260, height: 6 + b.width * 260, borderRadius: 20, backgroundColor: '#fff' }} />
                  <AppText variant="caption" style={{ color: '#fff', marginLeft: 6 }}>
                    {b.label}
                  </AppText>
                </PressableScale>
              );
            })}
          </View>
          <View style={[styles.row, { marginTop: spacing.sm }]}>
            <ToolButton icon="corner-up-left" label="Undo" disabled={!strokes.length} onPress={undo} />
            <ToolButton icon="corner-up-right" label="Redo" disabled={!redo.length} onPress={redoOne} />
            <ToolButton icon="refresh-ccw" label="Reset" disabled={!strokes.length} onPress={reset} />
          </View>
          <Button title={strokes.length ? 'Apply' : 'Use original'} icon="check" onPress={apply} loading={busy} disabled={!base} style={{ marginTop: spacing.md }} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function ToolButton({ icon, label, disabled, onPress }: { icon: keyof typeof Feather.glyphMap; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      scaleTo={pressScale.button}
      style={[styles.tool, { opacity: disabled ? 0.35 : 1 }]}
    >
      <Feather name={icon} size={18} color="#fff" />
      <AppText variant="caption" style={{ color: '#fff', marginLeft: 6 }}>
        {label}
      </AppText>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.xs },
  headerBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  canvasArea: { flex: 1, margin: spacing.md, alignItems: 'center', justifyContent: 'center' },
  controls: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  brush: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 44, borderRadius: radius.md, borderWidth: 1 },
  tool: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 44, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.1)' },
});
