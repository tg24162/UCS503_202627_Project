import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { useTheme } from '../state/AppContext';
import { spacing } from '../theme/theme';
import { formatINR, formatINRCompact } from '../utils/money';
import { AppText } from './AppText';

/**
 * Lightweight SVG charts built directly on react-native-svg (already required by
 * the icon/SVG stack) instead of a heavier charting dependency, which keeps the
 * Android build small and avoids version conflicts with the Expo SDK.
 */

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

export function DonutChart({
  slices,
  size = 200,
  thickness = 26,
  centerLabel,
  centerValue,
}: {
  slices: DonutSlice[];
  size?: number;
  thickness?: number;
  centerLabel: string;
  centerValue: string;
}) {
  const { colors } = useTheme();
  const [active, setActive] = useState<string | null>(null);
  const total = slices.reduce((s, x) => s + x.value, 0);
  const r = (size - thickness) / 2;
  const c = size / 2;
  let angle = -Math.PI / 2;
  const gap = slices.length > 1 ? 0.02 : 0;
  const activeSlice = slices.find((s) => s.key === active);
  return (
    <View style={{ alignItems: 'center' }}>
      <View style={{ width: size, height: size }}>
        <Svg width={size} height={size}>
          <Circle cx={c} cy={c} r={r} stroke={colors.surfaceAlt} strokeWidth={thickness} fill="none" />
          {total > 0 &&
            slices.map((s) => {
              const sweep = (s.value / total) * Math.PI * 2;
              const start = angle + gap / 2;
              const end = angle + sweep - gap / 2;
              angle += sweep;
              if (sweep >= Math.PI * 2 - 0.001) {
                return <Circle key={s.key} cx={c} cy={c} r={r} stroke={s.color} strokeWidth={thickness} fill="none" />;
              }
              return (
                <Path
                  key={s.key}
                  d={arcPath(c, c, r, start, Math.max(start + 0.001, end))}
                  stroke={s.color}
                  strokeWidth={active === s.key ? thickness + 6 : thickness}
                  strokeOpacity={active && active !== s.key ? 0.35 : 1}
                  fill="none"
                  onPress={() => setActive(active === s.key ? null : s.key)}
                />
              );
            })}
        </Svg>
        <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
          <AppText variant="caption" tone="muted">
            {activeSlice ? activeSlice.label : centerLabel}
          </AppText>
          <AppText variant="h2">{activeSlice ? formatINR(activeSlice.value) : centerValue}</AppText>
          {activeSlice && total ? (
            <AppText variant="caption" tone="muted">
              {Math.round((activeSlice.value * 1000) / total) / 10}%
            </AppText>
          ) : null}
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
            {sel.label}: <AppText variant="small" style={{ fontWeight: '700' }}>{formatINR(sel.value)}</AppText>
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
                  <SvgText x={x + barW / 2} y={y - 6} fontSize={10} fontWeight="600" fill={colors.textMuted} textAnchor="middle">
                    {formatINRCompact(d.value)}
                  </SvgText>
                ) : null}
                <SvgText x={i * slot + slot / 2} y={height - 6} fontSize={11} fill={colors.textMuted} textAnchor="middle">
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

export function Legend({ slices, total, onPress }: { slices: DonutSlice[]; total: number; onPress?: (key: string) => void }) {
  return (
    <View style={{ marginTop: spacing.lg }}>
      {slices.map((s) => (
        <Pressable key={s.key} onPress={() => onPress?.(s.key)} disabled={!onPress} style={styles.legendRow}>
          <View style={[styles.dot, { backgroundColor: s.color }]} />
          <AppText style={{ flex: 1 }}>{s.label}</AppText>
          <AppText variant="small" tone="muted" style={{ width: 52, textAlign: 'right' }}>
            {total ? `${Math.round((s.value * 1000) / total) / 10}%` : '0%'}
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
  legendRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  dot: { width: 10, height: 10, borderRadius: 5, marginRight: spacing.md },
});
