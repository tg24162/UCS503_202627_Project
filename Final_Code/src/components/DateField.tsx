import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Feather } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '../state/AppContext';
import { radius, spacing } from '../theme/theme';
import { addDays, formatDate, parseDateKey, toDateKey, todayKey, type DateKey } from '../utils/dates';
import { AppText } from './AppText';
import { Chip } from './Chips';

export function DateField({
  label,
  value,
  onChange,
  maximumDate,
  minimumDate,
  quickPicks = true,
  error,
}: {
  label: string;
  value: DateKey;
  onChange: (d: DateKey) => void;
  maximumDate?: DateKey;
  minimumDate?: DateKey;
  quickPicks?: boolean;
  error?: string | null;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const today = todayKey();
  const onPicked = (e: DateTimePickerEvent, d?: Date) => {
    setOpen(false);
    if (e.type === 'set' && d) onChange(toDateKey(d));
  };
  return (
    <View style={{ marginBottom: spacing.md }}>
      <AppText variant="caption" tone="muted" style={{ marginBottom: 6, textTransform: 'uppercase' }}>
        {label}
      </AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${formatDate(value)}. Change date`}
        onPress={() => setOpen(true)}
        style={[styles.box, { borderColor: error ? colors.danger : colors.border, backgroundColor: colors.surface }]}
      >
        <Feather name="calendar" size={18} color={colors.textFaint} style={{ marginRight: spacing.sm }} />
        <AppText style={{ flex: 1 }}>{formatDate(value)}</AppText>
        <Feather name="chevron-down" size={18} color={colors.textMuted} />
      </Pressable>
      {quickPicks ? (
        <View style={styles.quick}>
          <Chip label="Today" selected={value === today} onPress={() => onChange(today)} />
          <Chip label="Yesterday" selected={value === addDays(today, -1)} onPress={() => onChange(addDays(today, -1))} />
        </View>
      ) : null}
      {error ? (
        <AppText variant="small" tone="danger">
          {error}
        </AppText>
      ) : null}
      {open ? (
        <DateTimePicker
          value={parseDateKey(value)}
          mode="date"
          maximumDate={maximumDate ? parseDateKey(maximumDate) : undefined}
          minimumDate={minimumDate ? parseDateKey(minimumDate) : undefined}
          onChange={onPicked}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, minHeight: 50 },
  quick: { flexDirection: 'row', marginTop: spacing.sm },
});
