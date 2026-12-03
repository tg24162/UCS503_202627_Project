import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing } from 'react-native';

/**
 * Motion system. All animation in the app goes through these presets so movement feels
 * like one physical system: springs for anything the user touches or that appears in
 * response to them, short eased timings for fades and exits.
 *
 * Everything here is driven by React Native's Animated with `useNativeDriver: true`
 * (transform/opacity only), so frames are produced on the UI thread and stay smooth
 * while JavaScript is busy (database queries, OCR parsing).
 *
 * Reduced motion: when the system setting "Remove animations" is on, springs and
 * timings complete instantly and entrance effects are skipped.
 */

export type SpringPreset = { stiffness: number; damping: number; mass: number };

export const springs = {
  /** button / card press: quick, no visible overshoot */
  press: { stiffness: 520, damping: 34, mass: 0.7 },
  /** selections, indicators, toggles: fast with a hint of overshoot */
  snappy: { stiffness: 380, damping: 30, mass: 0.9 },
  /** sheets and larger surfaces: weighty, settles without bouncing */
  sheet: { stiffness: 260, damping: 30, mass: 1 },
  /** content entering: soft */
  gentle: { stiffness: 180, damping: 24, mass: 1 },
} satisfies Record<string, SpringPreset>;

export const durations = { instant: 0, fast: 140, base: 220, slow: 320 } as const;

export const easings = {
  /** standard: most UI movement */
  standard: Easing.bezier(0.2, 0, 0, 1),
  /** entering elements decelerate into place */
  decelerate: Easing.bezier(0, 0, 0, 1),
  /** leaving elements accelerate away */
  accelerate: Easing.bezier(0.3, 0, 1, 1),
};

/** Press feedback scale for buttons, rows and cards. Small: compression, not distortion. */
export const pressScale = { button: 0.97, card: 0.985, row: 0.985, icon: 0.9 } as const;

// ---- reduced motion ------------------------------------------------------------------

let reduced = false;
const listeners = new Set<(v: boolean) => void>();
AccessibilityInfo.isReduceMotionEnabled()
  .then((v) => {
    reduced = v;
    listeners.forEach((l) => l(v));
  })
  .catch(() => undefined);
AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => {
  reduced = v;
  listeners.forEach((l) => l(v));
});

export const isReducedMotion = () => reduced;

export function useReducedMotion(): boolean {
  const [v, setV] = useState(reduced);
  useEffect(() => {
    listeners.add(setV);
    return () => {
      listeners.delete(setV);
    };
  }, []);
  return v;
}

// ---- helpers ---------------------------------------------------------------------------

/** Spring an Animated.Value (native driver). Jumps straight to the value under reduced motion. */
export function spring(value: Animated.Value, toValue: number, preset: SpringPreset = springs.snappy, native = true) {
  if (reduced) {
    return Animated.timing(value, { toValue, duration: 0, useNativeDriver: native });
  }
  return Animated.spring(value, { toValue, ...preset, useNativeDriver: native });
}

/** Eased timing (native driver). Instant under reduced motion. */
export function timing(
  value: Animated.Value,
  toValue: number,
  duration: number = durations.base,
  easing: (t: number) => number = easings.standard,
  native = true,
) {
  return Animated.timing(value, { toValue, duration: reduced ? 0 : duration, easing, useNativeDriver: native });
}
