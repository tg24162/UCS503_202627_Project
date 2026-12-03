import { Feather } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useTheme } from '../state/AppContext';
import { haptic } from '../theme/haptics';
import { durations, easings, isReducedMotion, pressScale, spring, springs, timing } from '../theme/motion';
import { radius, spacing } from '../theme/theme';
import { MONTH_NAMES_SHORT } from '../utils/dates';
import { addMonthsToKey, monthKeyFromParts, monthLongLabel, monthParts, type MonthKey } from '../utils/periods';
import { AppText } from './AppText';
import { PressableScale } from './Pressables';
import { Sheet } from './Sheet';

/**
 * A label that slides in from the side it came from when `value` changes: going to the
 * next period it enters from the right, going back it enters from the left.
 */
function SlidingLabel({ text, direction, onPress, hint }: { text: string; direction: 1 | -1; onPress?: () => void; hint?: string }) {
  const [x] = useState(() => new Animated.Value(0));
  const [o] = useState(() => new Animated.Value(1));
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (isReducedMotion()) return;
    x.setValue(18 * direction);
    o.setValue(0.2);
    Animated.parallel([spring(x, 0, springs.snappy), timing(o, 1, durations.fast, easings.decelerate)]).start();
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps -- animate only when the label changes
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityHint={hint}
      accessibilityLabel={text}
      onPress={onPress}
      disabled={!onPress}
      scaleTo={pressScale.button}
      style={styles.label}
    >
      <Animated.View style={{ flexDirection: 'row', alignItems: 'center', opacity: o, transform: [{ translateX: x }] }}>
        <AppText variant="bodyStrong" numeric>
          {text}
        </AppText>
        {onPress ? <Feather name="chevron-down" size={16} color={colors.textMuted} style={{ marginLeft: 4 }} /> : null}
      </Animated.View>
    </PressableScale>
  );
}

function StepButton({ icon, label, disabled, onPress }: { icon: 'chevron-left' | 'chevron-right'; label: string; disabled?: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={() => {
        haptic.select();
        onPress();
      }}
      scaleTo={pressScale.icon}
      hitSlop={8}
      style={[styles.step, { backgroundColor: colors.surfaceAlt, opacity: disabled ? 0.35 : 1 }]}
    >
      <Feather name={icon} size={20} color={colors.text} />
    </PressableScale>
  );
}

/**
 * ‹ December 2026 › — previous/next month, and a tap on the label opens a month/year
 * picker. Months after `max` (normally the current month) cannot be selected.
 */
export function MonthStepper({ month, onChange, max, min }: { month: MonthKey; onChange: (m: MonthKey) => void; max: MonthKey; min?: MonthKey }) {
  const [dir, setDir] = useState<1 | -1>(1);
  const [picking, setPicking] = useState(false);
  const go = (n: 1 | -1) => {
    setDir(n);
    onChange(addMonthsToKey(month, n));
  };
  return (
    <View style={styles.row}>
      <StepButton icon="chevron-left" label="Previous month" disabled={!!min && month <= min} onPress={() => go(-1)} />
      <SlidingLabel text={monthLongLabel(month)} direction={dir} onPress={() => setPicking(true)} hint="Choose a month and year" />
      <StepButton icon="chevron-right" label="Next month" disabled={month >= max} onPress={() => go(1)} />
      <MonthPickerSheet
        visible={picking}
        value={month}
        max={max}
        min={min}
        onClose={() => setPicking(false)}
        onSelect={(m) => {
          setDir(m >= month ? 1 : -1);
          setPicking(false);
          onChange(m);
        }}
      />
    </View>
  );
}

/** ‹ 2026 › */
export function YearStepper({ year, onChange, max, min }: { year: number; onChange: (y: number) => void; max: number; min?: number }) {
  const [dir, setDir] = useState<1 | -1>(1);
  return (
    <View style={styles.row}>
      <StepButton icon="chevron-left" label="Previous year" disabled={min !== undefined && year <= min} onPress={() => { setDir(-1); onChange(year - 1); }} />
      <SlidingLabel text={String(year)} direction={dir} />
      <StepButton icon="chevron-right" label="Next year" disabled={year >= max} onPress={() => { setDir(1); onChange(year + 1); }} />
    </View>
  );
}

/** Direct month/year picker: a year stepper above a 4 × 3 month grid. */
export function MonthPickerSheet({
  visible,
  value,
  max,
  min,
  onSelect,
  onClose,
}: {
  visible: boolean;
  value: MonthKey;
  max: MonthKey;
  min?: MonthKey;
  onSelect: (m: MonthKey) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const [year, setYear] = useState(monthParts(value).year);
  const [shownFor, setShownFor] = useState(value);
  // Re-open on the selected month's year.
  if (visible && shownFor !== value) {
    setShownFor(value);
    setYear(monthParts(value).year);
  }
  const maxYear = monthParts(max).year;
  const minYear = min ? monthParts(min).year : undefined;
  return (
    <Sheet visible={visible} onClose={onClose}>
      <AppText variant="h2" style={{ marginBottom: spacing.md }}>
        Choose month
      </AppText>
      <YearStepper year={year} onChange={setYear} max={maxYear} min={minYear} />
      <View style={styles.grid}>
        {MONTH_NAMES_SHORT.map((name, i) => {
          const mk = monthKeyFromParts(year, i + 1);
          const disabled = mk > max || (!!min && mk < min);
          const selected = mk === value;
          return (
            <View key={name} style={styles.cellWrap}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={monthLongLabel(mk)}
              accessibilityState={{ selected, disabled }}
              disabled={disabled}
              onPress={() => {
                haptic.select();
                onSelect(mk);
              }}
              scaleTo={pressScale.button}
              style={[
                styles.cell,
                {
                  backgroundColor: selected ? colors.primary : colors.surfaceAlt,
                  opacity: disabled ? 0.35 : 1,
                },
              ]}
            >
              <AppText variant="bodyStrong" style={{ color: selected ? colors.onPrimary : colors.text }}>
                {name}
              </AppText>
            </PressableScale>
            </View>
          );
        })}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  step: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  label: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 44, borderRadius: radius.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.lg, marginHorizontal: -4 },
  cellWrap: { width: '33.33%', padding: 4 },
  cell: { minHeight: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
