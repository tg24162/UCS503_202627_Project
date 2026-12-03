import { Feather } from '@expo/vector-icons';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '../components/AppText';
import { useApp } from '../state/AppContext';
import { haptic } from '../theme/haptics';
import { spring, springs } from '../theme/motion';
import { radius, sizes } from '../theme/theme';

const ICONS: Record<string, keyof typeof Feather.glyphMap> = { Home: 'home', Scan: 'camera', Profile: 'user' };

/**
 * Bottom navigation. A tinted pill slides under the active tab with a spring; the active
 * icon lifts slightly and its label turns brand colour. Fixed height, so nothing jumps.
 * Hidden while the keyboard is open (same behaviour as before).
 */
export function TabBar({ state, descriptors, navigation, insets }: BottomTabBarProps) {
  const { colors, dark } = useApp().theme;
  const [width, setWidth] = useState(0);
  const [keyboard, setKeyboard] = useState(false);
  const [x] = useState(() => new Animated.Value(0));
  const placed = useRef(false);
  const count = state.routes.length;
  const tabW = width / Math.max(1, count);

  useEffect(() => {
    const s = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true));
    const h = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false));
    return () => {
      s.remove();
      h.remove();
    };
  }, []);

  useEffect(() => {
    if (!tabW) return;
    if (!placed.current) {
      x.setValue(state.index * tabW);
      placed.current = true;
    } else spring(x, state.index * tabW, springs.snappy).start();
  }, [state.index, tabW, x]);

  if (keyboard) return null;

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: colors.elevated,
          borderTopColor: colors.border,
          paddingBottom: Math.max(insets.bottom, 8),
          height: sizes.tabBar + Math.max(insets.bottom, 8),
        },
        !dark && styles.shadow,
      ]}
    >
      <View style={styles.row} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {tabW ? (
          <Animated.View pointerEvents="none" style={[styles.indicatorWrap, { width: tabW, transform: [{ translateX: x }] }]}>
            <View style={[styles.indicator, { backgroundColor: colors.primarySoft }]} />
          </Animated.View>
        ) : null}
        {state.routes.map((route, i) => {
          const focused = state.index === i;
          const { options } = descriptors[route.key];
          const label = typeof options.title === 'string' ? options.title : route.name;
          return (
            <TabItem
              key={route.key}
              label={label}
              icon={ICONS[route.name] ?? 'circle'}
              focused={focused}
              activeColor={colors.primary}
              inactiveColor={colors.textFaint}
              onPress={() => {
                const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!focused && !event.defaultPrevented) {
                  haptic.select();
                  navigation.navigate(route.name, route.params);
                }
              }}
              onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
            />
          );
        })}
      </View>
    </View>
  );
}

function TabItem({
  label,
  icon,
  focused,
  activeColor,
  inactiveColor,
  onPress,
  onLongPress,
}: {
  label: string;
  icon: keyof typeof Feather.glyphMap;
  focused: boolean;
  activeColor: string;
  inactiveColor: string;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const [v] = useState(() => new Animated.Value(focused ? 1 : 0));
  const [press] = useState(() => new Animated.Value(1));
  useEffect(() => {
    spring(v, focused ? 1 : 0, springs.snappy).start();
  }, [focused, v]);
  const color = focused ? activeColor : inactiveColor;
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={label}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={() => spring(press, 0.9, springs.press).start()}
      onPressOut={() => spring(press, 1, springs.press).start()}
      style={styles.item}
    >
      <Animated.View
        style={{
          alignItems: 'center',
          transform: [{ scale: press }, { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [1, -1] }) }],
        }}
      >
        <Feather name={icon} size={22} color={color} />
        <AppText variant="tab" style={{ color, marginTop: 3 }} numberOfLines={1}>
          {label}
        </AppText>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6 },
  shadow: { shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 12, shadowOffset: { width: 0, height: -2 }, elevation: 8 },
  row: { flexDirection: 'row', flex: 1 },
  indicatorWrap: { position: 'absolute', top: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  indicator: { width: 76, height: '100%', borderRadius: radius.md },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
