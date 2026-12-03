import { Feather } from '@expo/vector-icons';
import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, TextInput, View, type TextInputInstance, type TextInputProps } from 'react-native';
import { useTheme } from '../state/AppContext';
import { isReducedMotion } from '../theme/motion';
import { FONT_FAMILY, radius, sizes, spacing } from '../theme/theme';
import { AppText } from './AppText';
import { useKeyboardAware } from './KeyboardAware';

export interface TextFieldProps extends TextInputProps {
  label?: string;
  error?: string | null;
  hint?: string;
  icon?: keyof typeof Feather.glyphMap;
  prefix?: string;
  secureToggle?: boolean;
  /** visually marks a value the user changed from an auto-detected one */
  edited?: boolean;
  /** "large": prominent money entry (big tabular figures) */
  size?: 'default' | 'large';
}

/**
 * Text input. Rest: quiet sunken field. Focus: brand-coloured 1.5 px outline plus a soft
 * halo. Error: red outline, message below, and one short horizontal shake (native driver)
 * when the error first appears.
 */
export const TextField = forwardRef<TextInputInstance, TextFieldProps>(function TextField(
  { label, error, hint, icon, prefix, secureToggle, edited, size = 'default', style, ...rest },
  ref,
) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);
  const input = useRef<TextInputInstance>(null);
  useImperativeHandle(ref, () => input.current as TextInputInstance);
  // Registers with the enclosing Screen/sheet so it can keep this field above the keyboard.
  const keyboard = useKeyboardAware();
  const [shake] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!error || isReducedMotion()) return;
    shake.setValue(0);
    Animated.sequence(
      [6, -5, 3, 0].map((toValue) => Animated.timing(shake, { toValue, duration: 55, useNativeDriver: true })),
    ).start();
  }, [error, shake]);

  const borderColor = error ? colors.danger : focused ? colors.primary : edited ? colors.info : colors.border;
  return (
    <View style={styles.wrap}>
      {label ? (
        <AppText variant="caption" tone={focused ? 'primary' : 'muted'} style={styles.label}>
          {label}
        </AppText>
      ) : null}
      <Animated.View
        style={[
          styles.box,
          size === 'large' && styles.boxLarge,
          {
            borderColor,
            borderWidth: focused || error ? 1.5 : 1,
            backgroundColor: colors.surface,
            transform: [{ translateX: shake }],
          },
          focused && !error && { shadowColor: colors.primary, shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } },
        ]}
      >
        {icon ? <Feather name={icon} size={18} color={focused ? colors.primary : colors.textFaint} style={{ marginRight: spacing.sm }} /> : null}
        {prefix ? (
          <AppText variant={size === 'large' ? 'figure' : 'bodyStrong'} tone={size === 'large' ? 'faint' : 'muted'} style={{ marginRight: size === 'large' ? 6 : 4 }}>
            {prefix}
          </AppText>
        ) : null}
        <TextInput
          ref={input}
          placeholderTextColor={colors.textFaint}
          selectionColor={colors.primary + '55'}
          cursorColor={colors.primary}
          accessibilityLabel={rest.accessibilityLabel ?? label ?? rest.placeholder}
          maxFontSizeMultiplier={1.6}
          {...rest}
          secureTextEntry={secureToggle ? hidden : rest.secureTextEntry}
          onFocus={(e) => {
            setFocused(true);
            keyboard?.inputFocused(input.current);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            keyboard?.inputBlurred(input.current);
            rest.onBlur?.(e);
          }}
          onContentSizeChange={(e) => {
            if (rest.multiline) keyboard?.inputResized();
            rest.onContentSizeChange?.(e);
          }}
          style={[styles.input, size === 'large' && styles.inputLarge, { color: colors.text }, style]}
        />
        {secureToggle ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
            hitSlop={12}
            onPress={() => setHidden((h) => !h)}
            style={({ pressed }) => [styles.eye, { opacity: pressed ? 0.5 : 1 }]}
          >
            <Feather name={hidden ? 'eye' : 'eye-off'} size={18} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </Animated.View>
      {error ? (
        <View style={styles.msgRow}>
          <Feather name="alert-circle" size={13} color={colors.danger} style={{ marginRight: 5, marginTop: 2 }} />
          <AppText variant="small" tone="danger" style={{ flex: 1 }} accessibilityLiveRegion="polite">
            {error}
          </AppText>
        </View>
      ) : hint ? (
        <AppText variant="small" tone="faint" style={styles.msg}>
          {hint}
        </AppText>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.lg },
  label: { marginBottom: 7, textTransform: 'uppercase', letterSpacing: 0.6 },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    paddingHorizontal: 14,
    minHeight: sizes.control,
  },
  boxLarge: { minHeight: 72, paddingHorizontal: spacing.lg },
  input: { flex: 1, fontSize: 16, fontFamily: FONT_FAMILY, paddingVertical: 12 },
  inputLarge: { fontSize: 32, fontWeight: '700', letterSpacing: -0.8, fontVariant: ['tabular-nums'], paddingVertical: 8 },
  eye: { padding: 4, marginLeft: spacing.sm },
  msg: { marginTop: 6 },
  msgRow: { flexDirection: 'row', marginTop: 6 },
});
