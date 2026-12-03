import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Modal, PanResponder, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useTheme } from '../state/AppContext';
import { durations, easings, spring, springs, timing } from '../theme/motion';
import { radius, spacing } from '../theme/theme';
import { KeyboardAwareView } from './KeyboardAware';

/**
 * Bottom sheet in a modal.
 *
 * Motion: the sheet rises with a weighty spring while the backdrop fades in; it leaves
 * with a short accelerating slide. It can be dismissed by tapping the backdrop, the back
 * button, or dragging the handle down (released past 25 % of its height or flicked).
 *
 * Layout: the sheet sizes to its content, scrolls when it is taller than the space above
 * the keyboard, and keeps the focused field visible (KeyboardAwareView).
 *
 * `visible` may be toggled (the sheet animates out before unmounting) or the parent may
 * simply unmount it; dismiss gestures animate out first and then call `onClose`.
 */
export function Sheet({ visible = true, onClose, children }: { visible?: boolean; onClose: () => void; children: React.ReactNode }) {
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  const [present, setPresent] = useState(visible);
  if (visible && !present) setPresent(true);

  const [y] = useState(() => new Animated.Value(height));
  const [fade] = useState(() => new Animated.Value(0));
  const sheetH = useRef(400);
  const closing = useRef(false);

  const animateIn = useCallback(() => {
    closing.current = false;
    y.setValue(height);
    fade.setValue(0);
    Animated.parallel([spring(y, 0, springs.sheet), timing(fade, 1, durations.base, easings.decelerate)]).start();
  }, [fade, height, y]);

  const animateOut = useCallback(
    (done: () => void) => {
      if (closing.current) {
        // Already animated out (e.g. dismissed by gesture, then the parent hid it).
        done();
        return;
      }
      closing.current = true;
      Animated.parallel([
        timing(y, Math.max(sheetH.current, 300) + 40, durations.base, easings.accelerate),
        timing(fade, 0, durations.base, easings.accelerate),
      ]).start(() => done());
    },
    [fade, y],
  );

  useEffect(() => {
    if (visible) animateIn();
    else if (present) animateOut(() => setPresent(false));
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps -- react only to visibility changes

  const dismiss = useCallback(() => animateOut(onClose), [animateOut, onClose]);

  const dismissRef = useRef(dismiss);
  useEffect(() => {
    dismissRef.current = dismiss;
  }, [dismiss]);
  // The refs are read only inside the gesture callbacks (on touch), never during render.
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() =>
    PanResponder.create({
      // Claim the touch at once: the handle lives inside the sheet's ScrollView, which
      // would otherwise take the vertical drag for scrolling.
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_e, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => y.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_e, g) => {
        if (g.dy > sheetH.current * 0.25 || g.vy > 1.1) dismissRef.current();
        else spring(y, 0, springs.sheet).start();
      },
      onPanResponderTerminate: () => spring(y, 0, springs.sheet).start(),
    }),
  );

  if (!present) return null;
  return (
    <Modal visible transparent animationType="none" onRequestClose={dismiss} statusBarTranslucent>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay, opacity: fade }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessibilityRole="button" accessibilityLabel="Close" />
      </Animated.View>
      <Animated.View style={[styles.flex, { transform: [{ translateY: y }] }]} pointerEvents="box-none">
        <KeyboardAwareView
          style={styles.backdrop}
          scrollStyle={styles.scroll}
          contentContainerStyle={[styles.sheet, { backgroundColor: colors.elevated }]}
        >
          <View onLayout={(e) => (sheetH.current = e.nativeEvent.layout.height)} collapsable={false}>
            <View {...pan.panHandlers} style={styles.handleZone} accessibilityElementsHidden>
              <View style={[styles.handle, { backgroundColor: colors.border }]} />
            </View>
            {children}
          </View>
        </KeyboardAwareView>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { justifyContent: 'flex-end', paddingTop: spacing.xxxl, pointerEvents: 'box-none' },
  scroll: { flex: 0, flexGrow: 0, flexShrink: 1 },
  sheet: { borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, paddingHorizontal: spacing.xl, paddingBottom: spacing.xxxl },
  handleZone: { alignItems: 'center', paddingTop: 12, paddingBottom: spacing.lg, marginHorizontal: -spacing.xl },
  handle: { width: 38, height: 5, borderRadius: 3 },
});
