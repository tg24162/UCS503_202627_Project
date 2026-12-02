import { Feather } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { useTheme } from '../state/AppContext';
import { radius, spacing } from '../theme/theme';
import { AppText } from './AppText';

export interface TextFieldProps extends TextInputProps {
  label?: string;
  error?: string | null;
  hint?: string;
  icon?: keyof typeof Feather.glyphMap;
  prefix?: string;
  secureToggle?: boolean;
  /** visually marks a value the user changed from an auto-detected one */
  edited?: boolean;
}

export function TextField({ label, error, hint, icon, prefix, secureToggle, edited, style, ...rest }: TextFieldProps) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);
  const borderColor = error ? colors.danger : focused ? colors.primary : edited ? colors.info : colors.border;
  return (
    <View style={styles.wrap}>
      {label ? (
        <AppText variant="caption" tone="muted" style={styles.label}>
          {label}
        </AppText>
      ) : null}
      <View style={[styles.box, { borderColor, backgroundColor: colors.surface }]}>
        {icon ? <Feather name={icon} size={18} color={colors.textFaint} style={{ marginRight: spacing.sm }} /> : null}
        {prefix ? (
          <AppText variant="bodyStrong" tone="muted" style={{ marginRight: 4 }}>
            {prefix}
          </AppText>
        ) : null}
        <TextInput
          placeholderTextColor={colors.textFaint}
          {...rest}
          secureTextEntry={secureToggle ? hidden : rest.secureTextEntry}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          style={[styles.input, { color: colors.text }, style]}
        />
        {secureToggle ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
            hitSlop={10}
            onPress={() => setHidden((h) => !h)}
          >
            <Feather name={hidden ? 'eye' : 'eye-off'} size={18} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <AppText variant="small" tone="danger" style={styles.msg}>
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="small" tone="faint" style={styles.msg}>
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.md },
  label: { marginBottom: 6, textTransform: 'uppercase' },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    minHeight: 50,
  },
  input: { flex: 1, fontSize: 16, paddingVertical: 10 },
  msg: { marginTop: 4 },
});
