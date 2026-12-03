import React, { useEffect, useMemo, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { useTheme } from '../state/AppContext';
import { spacing, FONT_FAMILY } from '../theme/theme';
import { formatINR, formatINRCompact } from '../utils/money';
import { formatShare } from '../utils/percent';
import { AppText } from './AppText';

/**
 * Lightweight SVG charts built directly on react-native-svg (already required by
 * the icon/SVG stack) instead of a heavier charting dependency, which keeps the
 * Android build small and avoids version conflicts with the Expo SDK.
 */

const AnimatedPath = Animated.createAnimatedComponent(Path);

export interface DonutSlice {
  key: string;
  label: string;
  value: number;
  color: string;
}

function arcPath(cx: number, cy: number, r: number, start: number, end: number): string {
  const s = { x: cx + r * Math.cos(start), y: cy + r * Math.sin(start) };
  const e = { x: cx + r * Math.cos(end), y: cy + r * Math.sin(end) };
  const large = end - start > Math.PI ? 1 : 0;
  return `M ${s.x} ${s.y} A ${r} ${r} 0 ${large} 1 ${e.x} ${e.y}`;
}

/**
 * Donut with a tappable, glowing selection.
 *
 * The ring radius leaves PAD pixels of room inside the SVG viewport. Previously the
 * selected slice was drawn 6 px thicker on a ring that already touched the viewport
 * edge, so its outer half was clipped by the SVG bounds and the arc looked flattened /
 * polygonal. Now the thicker stroke and the glow layers always fit inside the canvas.
 */
export function DonutChart({
  slices,
  size = 210,
  thickness = 24,
  centerLabel,
  centerValue,
  selected,
  onSelect,
}: {
  slices: DonutSlice[];
  size?: number;
  thickness?: number;
  centerLabel: string;
  centerValue: string;
  selected?: string | null;
  onSelect?: (key: string | null) => void;
}) {
  const { colors } = useTheme();
  const [ownActive, setOwnActive] = useState<string | null>(null);
  const active = selected !== undefined ? selected : ownActive;
  const setActive = (k: string | null) => (onSelect ? onSelect(k) : setOwnActive(k));
  const total = slices.reduce((s, x) => s + x.value, 0);
  const GROW = 6;
  const GLOW = 14;
  const PAD = (thickness + GLOW) / 2 - thickness / 2 + 2; // room for the widest layer
  const r = (size - thickness) / 2 - PAD;
  const c = size / 2;
  const [anim] = useState(() => new Animated.Value(active ? 1 : 0));
  useEffect(() => {
    anim.setValue(0);
    if (active) Animated.timing(anim, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [active, anim]);

  // Precompute arcs; very small slices keep a minimum visible sweep.
  const arcs = useMemo(() => {
    const gap = slices.length > 1 ? 0.02 : 0;
    const sweeps = slices.map((s) => (total ? (s.value / total) * Math.PI * 2 : 0));
    const starts = sweeps.map((_, i) => -Math.PI / 2 + sweeps.slice(0, i).reduce((a, b) => a + b, 0));
    return slices.map((s, i) => {
      const sweep = sweeps[i];
      const start = starts[i] + gap / 2;
      const end = Math.max(start + 0.012, starts[i] + sweep - gap / 2);
      return { ...s, full: sweep >= Math.PI * 2 - 0.001, d: arcPath(c, c, r, start, end) };
    });
  }, [slices, total, c, r]);
  const activeArc = arcs.find((a) => a.key === active);
  const activeSlice = slices.find((s) => s.key === active);

  return (
    <View style={{ alignItems: 'center' }}>
      <View style={{ width: size, height: size }}>
        <Svg width={size} height={size}>
          <Circle cx={c} cy={c} r={r} stroke={colors.surfaceAlt} strokeWidth={thickness} fill="none" />
          {total > 0 &&
            arcs.map((a) =>
              a.full ? (
                <Circle key={a.key} cx={c} cy={c} r={r} stroke={a.color} strokeWidth={thickness} fill="none" onPress={() => setActive(active === a.key ? null : a.key)} />
              ) : (
                <Path
                  key={a.key}
                  d={a.d}
                  stroke={a.color}
                  strokeWidth={thickness}
                  strokeOpacity={active && active !== a.key ? 0.3 : 1}
                  fill="none"
                  onPress={() => setActive(active === a.key ? null : a.key)}
                />
              ),
            )}
          {activeArc && !activeArc.full ? (
            <G>
              {/* soft glow: two translucent wider strokes under the selected arc */}
              <AnimatedPath d={activeArc.d} stroke={activeArc.color} fill="none" strokeOpacity={0.14} strokeWidth={anim.interpolate({ inputRange: [0, 1], outputRange: [thickness, thickness + GLOW] })} />
              <AnimatedPath d={activeArc.d} stroke={activeArc.color} fill="none" strokeOpacity={0.24} strokeWidth={anim.interpolate({ inputRange: [0, 1], outputRange: [thickness, thickness + GLOW / 2] })} />
              <AnimatedPath
                d={activeArc.d}
                stroke={activeArc.color}
                fill="none"
                strokeWidth={anim.interpolate({ inputRange: [0, 1], outputRange: [thickness, thickness + GROW] })}
                onPress={() => setActive(null)}
              />
            </G>
          ) : null}
        </Svg>
        <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
          <AppText variant="caption" tone="muted" numberOfLines={1} style={{ maxWidth: r * 1.5 }}>
            {activeSlice ? activeSlice.label : centerLabel}
          </AppText>
          <AppText variant="h2">{activeSlice ? formatINR(activeSlice.value) : centerValue}</AppText>
          {activeSlice && total ? (
            <AppText variant="caption" tone="muted">
              {formatShare(activeSlice.value, total)} of spending
            </AppText>
          ) : (
            <AppText variant="caption" tone="faint">
              Tap a slice
            </AppText>
          )}
        </View>
      </View>
    </View>
  );
}

export interface BarDatum {
  key: string;
  label: string;
  value: number;
  highlight?: boolean;
  muted?: boolean;
  /** tooltip title (defaults to the label), e.g. "Mar 2026" */
  title?: string;
}

export function BarChart({ data, height = 180 }: { data: BarDatum[]; height?: number }) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const top = 22;
  const bottom = 22;
  const plotH = height - top - bottom;
  const slot = data.length ? width / data.length : 0;
  const barW = Math.min(34, slot * 0.56);
  const sel = data.find((d) => d.key === selected);
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <View style={{ height: 20, marginBottom: 4 }}>
        {sel ? (
          <AppText variant="small" tone="muted">
            {sel.title ?? sel.label}: <AppText variant="small" style={{ fontWeight: '700' }}>{formatINR(sel.value)}</AppText>
          </AppText>
        ) : (
          <AppText variant="small" tone="faint">
            Tap a bar for details
          </AppText>
        )}
      </View>
      {width > 0 ? (
        <Svg width={width} height={height}>
          {[0, 0.5, 1].map((f) => (
            <Line
              key={f}
              x1={0}
              x2={width}
              y1={top + plotH * (1 - f)}
              y2={top + plotH * (1 - f)}
              stroke={colors.border}
              strokeDasharray={f === 0 ? undefined : '4 4'}
              strokeWidth={1}
            />
          ))}
          {data.map((d, i) => {
            const h = d.value > 0 ? Math.max(3, (d.value / max) * plotH) : 0;
            const x = i * slot + (slot - barW) / 2;
            const y = top + plotH - h;
            const fill = d.key === selected || d.highlight ? colors.primary : d.muted ? colors.border : colors.primary + 'AA';
            return (
              <G key={d.key} onPress={() => setSelected(selected === d.key ? null : d.key)}>
                <Rect x={i * slot} y={0} width={slot} height={height} fill="transparent" />
                {h > 0 ? <Rect x={x} y={y} width={barW} height={h} rx={5} fill={fill} /> : null}
                {d.value > 0 && (d.highlight || d.key === selected) ? (
                  <SvgText fontFamily={FONT_FAMILY} x={x + barW / 2} y={y - 6} fontSize={10} fontWeight="600" fill={colors.textMuted} textAnchor="middle">
                    {formatINRCompact(d.value)}
                  </SvgText>
                ) : null}
                <SvgText fontFamily={FONT_FAMILY} x={i * slot + slot / 2} y={height - 6} fontSize={11} fill={colors.textMuted} textAnchor="middle">
                  {d.label}
                </SvgText>
              </G>
            );
          })}
        </Svg>
      ) : (
        <View style={{ height }} />
      )}
    </View>
  );
}

// ---------- line chart ----------

/** Monotone cubic interpolation (Fritsch–Carlson): smooth, never overshoots below ₹0. */
export function monotonePath(pts: { x: number; y: number }[]): string {
  const n = pts.length;
  if (!n) return '';
  if (n === 1) return `M ${pts[0].x} ${pts[0].y}`;
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1].x - pts[i].x);
    m.push((pts[i + 1].y - pts[i].y) / (dx[i] || 1));
  }
  const t: number[] = new Array(n);
  t[0] = m[0];
  t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i] / m[i];
    const b = t[i + 1] / m[i];
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      t[i] = k * a * m[i];
      t[i + 1] = k * b * m[i];
    }
  }
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C ${pts[i].x + h} ${pts[i].y + t[i] * h} ${pts[i + 1].x - h} ${pts[i + 1].y - t[i + 1] * h} ${pts[i + 1].x} ${pts[i + 1].y}`;
  }
  return d;
}

/** Rounds a maximum up to 1, 2 or 5 × 10^k so the axis labels are readable. */
function niceMax(v: number): number {
  if (v <= 0) return 100;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

export interface LinePoint {
  key: string;
  /** x-axis label (shown for a few evenly spaced points) */
  label: string;
  /** tooltip title, e.g. "Tue, 2 Dec" */
  title: string;
  value: number;
}

/**
 * Daily spending line with optional previous-period overlay and a reference line.
 * Tap or drag across the chart to read a day's value. Points before `firstIndex`
 * (before tracking started) are not drawn, because those days are unknown, not ₹0.
 */
export function LineChart({
  points,
  previous,
  reference,
  firstIndex = 0,
  height = 200,
  labelEvery: labelEveryProp,
  hint = 'Tap or drag across the chart to see a day',
}: {
  points: LinePoint[];
  previous?: number[] | null;
  /** Horizontal dashed line (e.g. daily budget); label it in the caller's legend. */
  reference?: number | null;
  firstIndex?: number;
  height?: number;
  /** show every n-th x label (counted back from the last point) */
  labelEvery?: number;
  /** placeholder above the chart before a point is selected */
  hint?: string;
}) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const [appear] = useState(() => new Animated.Value(0));
  const dataKey = `${points.length}:${points[0]?.key}:${points[points.length - 1]?.key}`;
  // The selection belongs to one data set; switching the range clears it without an effect.
  const [selState, setSelState] = useState<{ dataKey: string; index: number } | null>(null);
  const sel = selState && selState.dataKey === dataKey ? selState.index : null;
  const setSel = (index: number) => setSelState({ dataKey, index });
  useEffect(() => {
    appear.setValue(0);
    Animated.timing(appear, { toValue: 1, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [dataKey, appear]);

  const padL = 44;
  const padR = 10;
  const top = 14;
  const bottom = 24;
  const plotW = Math.max(1, width - padL - padR);
  const plotH = height - top - bottom;
  const n = points.length;
  const yMax = niceMax(Math.max(1, ...points.map((p) => p.value), ...(previous ?? []), reference ?? 0) * 1.05);
  const xAt = (i: number) => padL + (n > 1 ? (i * plotW) / (n - 1) : plotW / 2);
  const yAt = (v: number) => top + plotH - (v / yMax) * plotH;

  const shown = points.map((p, i) => ({ x: xAt(i), y: yAt(p.value), i })).filter((p) => p.i >= firstIndex);
  const line = monotonePath(shown);
  const area = shown.length > 1 ? `${line} L ${shown[shown.length - 1].x} ${top + plotH} L ${shown[0].x} ${top + plotH} Z` : '';
  const prevLine = previous && previous.length === n ? monotonePath(previous.map((v, i) => ({ x: xAt(i), y: yAt(v) }))) : '';
  const labelEvery = labelEveryProp ?? (n <= 7 ? 1 : n <= 31 ? 7 : 15);
  const showDots = n <= 31;

  const pick = (x: number) => {
    if (n === 0 || plotW <= 0) return;
    const i = Math.round(((x - padL) / plotW) * (n - 1));
    setSel(Math.min(n - 1, Math.max(firstIndex, i)));
  };
  const s = sel !== null ? points[sel] : null;

  return (
    <View>
      <View style={styles.tooltip}>
        {s ? (
          <AppText variant="small" tone="muted" numberOfLines={1}>
            {s.title}: <AppText variant="small" style={{ fontWeight: '700' }}>{formatINR(s.value)}</AppText>
            {previous && previous.length === n ? `  ·  previous period ${formatINR(previous[sel!])}` : ''}
          </AppText>
        ) : (
          <AppText variant="small" tone="faint">
            {hint}
          </AppText>
        )}
      </View>
      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => true}
        onResponderGrant={(e) => pick(e.nativeEvent.locationX)}
        onResponderMove={(e) => pick(e.nativeEvent.locationX)}
        style={{ height }}
      >
        {width > 0 ? (
          <Animated.View style={{ opacity: appear, transform: [{ translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}>
            <Svg width={width} height={height}>
              <Defs>
                <LinearGradient id="lineFill" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={colors.primary} stopOpacity={0.22} />
                  <Stop offset="1" stopColor={colors.primary} stopOpacity={0.02} />
                </LinearGradient>
              </Defs>
              {[0, 0.5, 1].map((f) => (
                <G key={f}>
                  <Line x1={padL} x2={width - padR} y1={top + plotH * (1 - f)} y2={top + plotH * (1 - f)} stroke={colors.border} strokeDasharray={f === 0 ? undefined : '4 4'} strokeWidth={1} />
                  <SvgText fontFamily={FONT_FAMILY} x={padL - 6} y={top + plotH * (1 - f) + 4} fontSize={10} fill={colors.textMuted} textAnchor="end">
                    {formatINRCompact(Math.round(yMax * f))}
                  </SvgText>
                </G>
              ))}
              {reference ? (
                <G>
                  <Line x1={padL} x2={width - padR} y1={yAt(reference)} y2={yAt(reference)} stroke={colors.warning} strokeDasharray="6 4" strokeWidth={1.5} />
                </G>
              ) : null}
              {prevLine ? <Path d={prevLine} stroke={colors.textMuted} strokeOpacity={0.55} strokeWidth={1.5} strokeDasharray="4 4" fill="none" /> : null}
              {area ? <Path d={area} fill="url(#lineFill)" /> : null}
              {line ? <Path d={line} stroke={colors.primary} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" /> : null}
              {showDots &&
                shown.map((p) =>
                  points[p.i].value > 0 && p.i !== sel ? <Circle key={p.i} cx={p.x} cy={p.y} r={2.6} fill={colors.primary} /> : null,
                )}
              {sel !== null ? (
                <G>
                  <Line x1={xAt(sel)} x2={xAt(sel)} y1={top} y2={top + plotH} stroke={colors.textMuted} strokeOpacity={0.5} strokeWidth={1} />
                  <Circle cx={xAt(sel)} cy={yAt(points[sel].value)} r={8} fill={colors.primary} fillOpacity={0.18} />
                  <Circle cx={xAt(sel)} cy={yAt(points[sel].value)} r={4.5} fill={colors.surface} stroke={colors.primary} strokeWidth={2.5} />
                </G>
              ) : null}
              {points.map((p, i) => {
                // every `labelEvery`-th day, counted back from today so the last label is today
                const fromEnd = n - 1 - i;
                if (fromEnd % labelEvery !== 0) return null;
                if (i < labelEvery / 2 && i !== 0 && n > 7) return null;
                return (
                  <SvgText fontFamily={FONT_FAMILY} key={p.key} x={xAt(i)} y={height - 6} fontSize={10} fill={colors.textMuted} textAnchor={i === 0 && n > 7 ? 'start' : i === n - 1 && n > 7 ? 'end' : 'middle'}>
                    {p.label}
                  </SvgText>
                );
              })}
            </Svg>
          </Animated.View>
        ) : null}
      </View>
    </View>
  );
}

export function Legend({ slices, total, onPress, selected }: { slices: DonutSlice[]; total: number; onPress?: (key: string) => void; selected?: string | null }) {
  const { colors } = useTheme();
  return (
    <View style={{ marginTop: spacing.lg }}>
      {slices.map((s) => (
        <Pressable
          key={s.key}
          onPress={() => onPress?.(s.key)}
          disabled={!onPress}
          style={[styles.legendRow, selected === s.key && { backgroundColor: colors.surfaceAlt }, selected && selected !== s.key && { opacity: 0.55 }]}
        >
          <View style={[styles.dot, { backgroundColor: s.color }]} />
          <AppText style={{ flex: 1 }}>{s.label}</AppText>
          <AppText variant="small" tone="muted" style={{ width: 56, textAlign: 'right' }}>
            {formatShare(s.value, total)}
          </AppText>
          <AppText variant="bodyStrong" style={{ minWidth: 92, textAlign: 'right' }}>
            {formatINR(s.value)}
          </AppText>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  legendRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 6, borderRadius: 8, marginHorizontal: -6 },
  dot: { width: 10, height: 10, borderRadius: 5, marginRight: spacing.md },
  tooltip: { height: 20, marginBottom: 4 },
});
