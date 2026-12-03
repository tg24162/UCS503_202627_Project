import * as Haptics from 'expo-haptics';

/**
 * Restrained haptic feedback for meaningful moments only (never on every tap):
 *  - select:  choosing an important option (category, segment, tab)
 *  - success: something was saved / confirmed
 *  - warning: validation failed or a limit was crossed
 *  - impact:  a physical action such as taking a photo
 * Failures (no vibrator, unsupported device) are ignored.
 */
const safe = (p: Promise<void>) => {
  p.catch(() => undefined);
};

export const haptic = {
  select: () => safe(Haptics.selectionAsync()),
  success: () => safe(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  warning: () => safe(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
  impact: () => safe(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
};
