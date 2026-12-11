import { Pressable, StyleSheet, View } from 'react-native';
import { Feather } from './Icon';
import { useTheme } from '../context/ThemeContext';
import { PALETTES, PALETTE_KEYS, RADIUS } from '../theme/palettes';
import { Segmented, Txt, tap } from './ui';

/** Palette cards (with a live mini-preview) + light/dark/system switch. */
export default function ThemePicker() {
  const { c, palette, setPalette, mode, setMode, isDark } = useTheme();
  return (
    <View>
      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { key: 'light', label: 'Light', icon: 'sun' },
          { key: 'dark', label: 'Dark', icon: 'moon' },
          { key: 'system', label: 'Auto', icon: 'smartphone' },
        ]}
      />
      <View style={{ gap: 10, marginTop: 14 }}>
        {PALETTE_KEYS.map((key) => {
          const p = PALETTES[key];
          const v = p[isDark ? 'dark' : 'light'];
          const on = key === palette;
          return (
            <Pressable
              key={key}
              onPress={() => {
                tap();
                setPalette(key);
              }}
              style={({ pressed }) => [
                styles.row,
                { borderColor: on ? c.text : c.border, backgroundColor: c.card, opacity: pressed ? 0.8 : 1 },
              ]}
            >
              {/* mini preview of the palette */}
              <View style={[styles.preview, { backgroundColor: v.bg, borderColor: v.border }]}>
                <View style={{ height: 6, width: 26, borderRadius: 3, backgroundColor: v.text }} />
                <View style={{ height: 4, width: 18, borderRadius: 2, backgroundColor: v.muted, marginTop: 4 }} />
                <View style={{ flexDirection: 'row', gap: 3, marginTop: 6 }}>
                  <View style={{ height: 12, flex: 1, borderRadius: 3, backgroundColor: v.surface }} />
                  <View style={{ height: 12, flex: 1, borderRadius: 3, backgroundColor: v.accent }} />
                </View>
              </View>
              <View style={{ flex: 1 }}>
                <Txt weight="semibold">{p.label}</Txt>
                <Txt variant="small" muted>
                  {p.blurb}
                </Txt>
              </View>
              <View style={[styles.radio, { borderColor: on ? c.text : c.border, backgroundColor: on ? c.text : 'transparent' }]}>
                {on && <Feather name="check" size={12} color={c.bg} />}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, borderRadius: RADIUS.lg, borderWidth: 1 },
  preview: { width: 64, height: 52, borderRadius: 10, borderWidth: 1, padding: 8 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
