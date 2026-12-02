import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';
import { lightPalette } from '../theme/theme';

const NAME = 'PrudenceMoney';

/**
 * Branded launch animation (~2 s).
 *
 * Each letter is its own Animated.Text laid out at its FINAL position; a translateX
 * offset proportional to its distance from the word's centre spreads the letters
 * apart. Animating one progress value from 1 → 0 makes the letters converge into the
 * normal word. Only transform/opacity are animated, so it runs on the native driver
 * at 60 fps independently of the JS thread (database start-up runs in parallel).
 *
 * Timeline: converge 0–1100 ms · tagline/underline 900–1400 ms · hold · fade out at
 * ~1900 ms, then `onFinish` (the parent waits for both this and app initialisation).
 */
export function SplashAnimation({ onFinish }: { onFinish: () => void }) {
  const { width } = useWindowDimensions();
  const spread = useRef(new Animated.Value(1)).current;
  const letterOpacity = useRef(new Animated.Value(0)).current;
  const accent = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const fontSize = Math.min(40, (width - 48) / 7.4);
  const letters = useMemo(() => NAME.split(''), []);
  const mid = (letters.length - 1) / 2;
  const spacingPx = fontSize * 0.95; // extra offset per letter at full spread

  useEffect(() => {
    const anim = Animated.sequence([
      Animated.parallel([
        Animated.timing(letterOpacity, { toValue: 1, duration: 450, useNativeDriver: true }),
        Animated.timing(spread, { toValue: 0, duration: 1100, easing: Easing.bezier(0.16, 1, 0.3, 1), useNativeDriver: true }),
        Animated.timing(accent, { toValue: 1, duration: 500, delay: 850, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]),
      Animated.delay(350),
      Animated.timing(fade, { toValue: 0, duration: 350, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]);
    anim.start(({ finished }) => {
      if (finished) onFinish();
    });
    return () => anim.stop();
  }, [accent, fade, letterOpacity, onFinish, spread]);

  return (
    <Animated.View style={[styles.root, { opacity: fade }]} accessibilityLabel="PrudenceMoney" accessible>
      <View style={styles.word}>
        {letters.map((ch, i) => {
          const offset = (i - mid) * spacingPx;
          return (
            <Animated.Text
              key={i}
              style={[
                styles.letter,
                {
                  fontSize,
                  color: i >= 8 ? '#CFE3D8' : '#FFFFFF', // "Money" in a lighter tint
                  opacity: letterOpacity,
                  transform: [
                    { translateX: spread.interpolate({ inputRange: [0, 1], outputRange: [0, offset] }) },
                    { scale: spread.interpolate({ inputRange: [0, 1], outputRange: [1, 0.92] }) },
                  ],
                },
              ]}
            >
              {ch}
            </Animated.Text>
          );
        })}
      </View>
      <Animated.View
        style={[
          styles.rule,
          { opacity: accent, transform: [{ scaleX: accent.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] }) }] },
        ]}
      />
      <Animated.Text
        style={[
          styles.tagline,
          { opacity: accent, transform: [{ translateY: accent.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] },
        ]}
      >
        Spend with intention
      </Animated.Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: lightPalette.primary, alignItems: 'center', justifyContent: 'center' },
  word: { flexDirection: 'row' },
  letter: { fontWeight: '700', letterSpacing: 0.2 },
  rule: { width: 48, height: 3, borderRadius: 2, backgroundColor: '#C9A86A', marginTop: 18 },
  tagline: { color: '#CFE3D8', fontSize: 14, letterSpacing: 2, marginTop: 14, textTransform: 'uppercase' },
});
