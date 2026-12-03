import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  Platform,
  ScrollView,
  View,
  type HostInstance,
  type KeyboardEvent,
  type LayoutRectangle,
  type ScrollViewInstance,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
  type StyleProp,
  type TextInputInstance,
  type ViewStyle,
} from 'react-native';

/**
 * Application-wide keyboard handling.
 *
 * Why this exists: the app targets Android 15+ with edge-to-edge enabled. In that mode
 * `windowSoftInputMode="adjustResize"` no longer shrinks the window, so a plain
 * KeyboardAvoidingView/ScrollView leaves fields near the bottom (and footer buttons)
 * underneath the keyboard.
 *
 * KeyboardAwareView measures how much of itself the keyboard actually covers and pads
 * its bottom by exactly that amount (0 when the system already resized the window, so
 * nothing is applied twice). Its ScrollView therefore ends at the keyboard, the footer
 * sits directly above it, and the focused TextField is scrolled into view with a margin
 * - on focus, when the keyboard opens or changes height, and while a multiline field
 * grows. Fields register through context, so a sheet/modal and the screen behind it
 * each manage only their own inputs.
 */

interface KeyboardAwareCtx {
  inputFocused: (input: TextInputInstance | null) => void;
  inputBlurred: (input: TextInputInstance | null) => void;
  /** call when the focused input changed height (multiline text grew) */
  inputResized: () => void;
}

const Ctx = createContext<KeyboardAwareCtx | null>(null);
export const useKeyboardAware = () => useContext(Ctx);

/** space kept between the bottom of the focused field and the keyboard/footer */
const BOTTOM_GAP = 24;
const TOP_GAP = 12;

const SHOW_EVENT = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
const HIDE_EVENT = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

export function KeyboardAwareView({
  children,
  scroll = true,
  style,
  scrollStyle,
  contentContainerStyle,
  footer,
  refreshControl,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  style?: StyleProp<ViewStyle>;
  scrollStyle?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  footer?: React.ReactNode;
  refreshControl?: ScrollViewProps['refreshControl'];
}) {
  const root = useRef<HostInstance>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const scrollY = useRef(0);
  const scrollLayout = useRef<LayoutRectangle | null>(null);
  const focused = useRef<TextInputInstance | null>(null);
  const keyboardTop = useRef<number | null>(null);
  const [inset, setInset] = useState(0);

  const ensureVisible = useCallback(() => {
    const input = focused.current;
    const sv = scrollRef.current;
    const layout = scrollLayout.current;
    const kbTop = keyboardTop.current;
    if (!input || !sv || !layout || kbTop === null || !root.current) return;
    if (typeof input.isFocused === 'function' && !input.isFocused()) return;
    root.current.measureInWindow((_rx, ry) => {
      input.measureInWindow((_ix, iy, _iw, ih) => {
        if (!ih) return;
        const top = ry + layout.y + TOP_GAP;
        const bottom = Math.min(ry + layout.y + layout.height, kbTop) - BOTTOM_GAP;
        let delta = 0;
        if (iy + ih > bottom) delta = Math.min(iy + ih - bottom, iy - top); // never push the field's top out of view
        else if (iy < top) delta = iy - top;
        if (Math.abs(delta) > 1) sv.scrollTo({ y: Math.max(0, scrollY.current + delta), animated: true });
      });
    });
  }, []);

  const recomputeInset = useCallback(() => {
    const kbTop = keyboardTop.current;
    if (kbTop === null || !root.current) {
      setInset(0);
      return;
    }
    root.current.measureInWindow((_x, y, _w, h) => {
      const overlap = Math.max(0, Math.round(y + h - kbTop));
      setInset((prev) => {
        // Same inset: no relayout will follow, so scroll the field now.
        if (prev === overlap) setTimeout(ensureVisible, 30);
        return overlap;
      });
    });
  }, [ensureVisible]);

  useEffect(() => {
    const show = Keyboard.addListener(SHOW_EVENT, (e: KeyboardEvent) => {
      keyboardTop.current = e.endCoordinates.screenY;
      recomputeInset();
    });
    const hide = Keyboard.addListener(HIDE_EVENT, () => {
      keyboardTop.current = null;
      setInset(0);
    });
    // The keyboard may already be open when this view mounts (e.g. a sheet opened from a focused field).
    const metrics = Keyboard.metrics();
    if (Keyboard.isVisible() && metrics) {
      keyboardTop.current = metrics.screenY;
      setTimeout(recomputeInset, 0);
    }
    return () => {
      show.remove();
      hide.remove();
    };
  }, [recomputeInset]);

  const ctx = useMemo<KeyboardAwareCtx>(
    () => ({
      inputFocused: (input) => {
        focused.current = input;
        if (keyboardTop.current !== null) setTimeout(ensureVisible, 60);
      },
      inputBlurred: (input) => {
        if (focused.current === input) focused.current = null;
      },
      inputResized: () => {
        if (keyboardTop.current !== null) requestAnimationFrame(ensureVisible);
      },
    }),
    [ensureVisible],
  );

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollY.current = e.nativeEvent.contentOffset.y;
  };

  return (
    <Ctx.Provider value={ctx}>
      <View ref={root} collapsable={false} style={[{ flex: 1 }, style, { paddingBottom: inset }]}>
        {scroll ? (
          <ScrollView
            ref={scrollRef}
            style={[{ flex: 1 }, scrollStyle]}
            contentContainerStyle={contentContainerStyle}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="none"
            onScroll={onScroll}
            scrollEventThrottle={32}
            onLayout={(e) => {
              scrollLayout.current = e.nativeEvent.layout;
              if (keyboardTop.current !== null) requestAnimationFrame(ensureVisible);
            }}
            refreshControl={refreshControl}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={[{ flex: 1 }, contentContainerStyle]}>{children}</View>
        )}
        {footer}
      </View>
    </Ctx.Provider>
  );
}
