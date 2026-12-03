import React, { useEffect, useMemo, useState } from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { isReducedMotion } from '../theme/motion';
import { FONT_FAMILY, lightPalette } from '../theme/theme';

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
  const [spread] = useState(() => new Animated.Value(1));
  const [letterOpacity] = useState(() => new Animated.Value(0));
  const [accent] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(1));
  const fontSize = Math.min(40, (width - 48) / 7.4);
  const letters = useMemo(() => NAME.split(''), []);
  const mid = (letters.length - 1) / 2;
  const spacingPx = fontSize * 0.95; // extra offset per letter at full spread

  useEffect(() => {
    if (isReducedMotion()) {
      // No movement: show the finished wordmark, hold briefly, then cross-fade out.
      spread.setValue(0);
      letterOpacity.setValue(1);
      accent.setValue(1);
      const calm = Animated.sequence([Animated.delay(700), Animated.timing(fade, { toValue: 0, duration: 250, useNativeDriver: true })]);
      calm.start(({ finished }) => finished && onFinish());
      return () => calm.stop();
    }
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
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
        <Defs>
          <LinearGradient id="splash" x1="0" y1="0" x2="0.6" y2="1">
            <Stop offset="0" stopColor={lightPalette.heroStart} />
            <Stop offset="1" stopColor={lightPalette.heroEnd} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#splash)" />
      </Svg>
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
                  color: i >= 8 ? lightPalette.onHeroMuted : lightPalette.onHero, // "Money" in a lighter tint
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
  root: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#1F4D3F', alignItems: 'center', justifyContent: 'center' },
  word: { flexDirection: 'row' },
  letter: { fontFamily: FONT_FAMILY, fontWeight: '700', letterSpacing: -0.4 },
  rule: { width: 48, height: 3, borderRadius: 2, backgroundColor: '#C9A86A', marginTop: 18 }, // brass accent
  tagline: { fontFamily: FONT_FAMILY, fontWeight: '500', color: lightPalette.onHeroMuted, fontSize: 13, letterSpacing: 2.4, marginTop: 14, textTransform: 'uppercase' },
});
