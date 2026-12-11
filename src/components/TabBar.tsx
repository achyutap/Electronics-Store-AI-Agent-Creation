import { useEffect, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from './Icon';
import { useTheme } from '../context/ThemeContext';
import { Txt, tap } from './ui';

/**
 * Minimal custom tab bar: icon + label, active tab gets a small pill behind the icon.
 * Screens provide options.tabBarIconName and optional options.tabBarBadge.
 */
export default function TabBar({ state, descriptors, navigation }: any) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const routes = state.routes.filter((r) => descriptors[r.key].options.href !== null);
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  // Opt-in per tab (options.tabBarHideOnKeyboard), so chat-style screens get the full height.
  if (keyboard && descriptors[state.routes[state.index].key].options.tabBarHideOnKeyboard) return null;

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: c.card,
          borderTopColor: c.border,
          paddingBottom: Math.max(insets.bottom, 10),
        },
      ]}
    >
      {routes.map((route) => {
        const { options } = descriptors[route.key];
        const focused = state.routes[state.index].key === route.key;
        const label = options.title ?? route.name;
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            onPress={() => {
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) {
                tap();
                navigation.navigate(route.name, route.params);
              }
            }}
            style={styles.item}
          >
            <View style={[styles.pill, focused && { backgroundColor: c.surface }]}>
              <Feather name={options.tabBarIconName || 'circle'} size={20} color={focused ? c.text : c.muted} />
              {!!options.tabBarBadge && (
                <View style={[styles.badge, { backgroundColor: c.text, borderColor: c.card }]}>
                  <Txt variant="caption" weight="bold" color={c.bg} style={{ fontSize: 10, lineHeight: 12 }}>
                    {options.tabBarBadge}
                  </Txt>
                </View>
              )}
            </View>
            <Txt variant="caption" weight={focused ? 'semibold' : 'medium'} color={focused ? c.text : c.muted} style={{ fontSize: 11 }}>
              {label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  item: { flex: 1, alignItems: 'center', gap: 3 },
  pill: { width: 52, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    top: -2,
    right: 6,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
});
