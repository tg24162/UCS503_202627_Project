import React, { useMemo, useState } from 'react';
import { Animated, Pressable, type GestureResponderEvent, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { pressScale, spring, springs } from '../theme/motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export type PressableScaleProps = Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>;
  /** how far to compress on press (1 = none) */
  scaleTo?: number;
  /** dims slightly while pressed, for flat rows without a fill */
  dimTo?: number;
};

/**
 * Tactile press feedback: the element compresses with a fast spring on touch-down and
 * springs back on release. Runs on the native driver, so it responds on the first frame
 * even when JavaScript is busy. Use for anything tappable that is not a plain link.
 */
export function PressableScale({ style, scaleTo = pressScale.button, dimTo = 1, onPressIn, onPressOut, children, disabled, ...rest }: PressableScaleProps) {
  const [v] = useState(() => new Animated.Value(0));
  const { scale, opacity } = useMemo(
    () => ({
      scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, scaleTo] }),
      opacity: v.interpolate({ inputRange: [0, 1], outputRange: [1, dimTo] }),
    }),
    [v, scaleTo, dimTo],
  );
  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={(e: GestureResponderEvent) => {
        spring(v, 1, springs.press).start();
        onPressIn?.(e);
      }}
      onPressOut={(e: GestureResponderEvent) => {
        spring(v, 0, springs.press).start();
        onPressOut?.(e);
      }}
      // Only animate opacity when dimming is requested, so a caller's own opacity (e.g. a
      // disabled state) is not overridden.
      style={[style, dimTo !== 1 ? { transform: [{ scale }], opacity } : { transform: [{ scale }] }]}
    >
      {children}
    </AnimatedPressable>
  );
}
