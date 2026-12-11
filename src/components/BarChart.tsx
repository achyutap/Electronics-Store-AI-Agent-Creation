import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { Txt } from './ui';

/**
 * Single-series column chart. One hue (the theme ink), thin bars with rounded
 * tops anchored to the baseline, recessive gridline, no legend. Tap a bar to
 * read its exact value (the touch equivalent of a hover tooltip).
 */
export default function BarChart({ data, format = (v) => String(v), height = 150 }) {
  const { c } = useTheme();
  const [active, setActive] = useState(data.length - 1);
  const max = Math.max(1, ...data.map((d) => d.value));
  const sel = data[active];

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 14 }}>
        <Txt variant="h2">{format(sel?.value ?? 0)}</Txt>
        <Txt variant="small" muted>
          {sel?.full}
        </Txt>
      </View>
      <View style={{ height, flexDirection: 'row', alignItems: 'flex-end', gap: 2 }}>
        <View style={[StyleSheet.absoluteFill, { borderBottomWidth: 1, borderColor: c.border }]} pointerEvents="none" />
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, borderTopWidth: StyleSheet.hairlineWidth, borderStyle: 'dashed', borderColor: c.border }} pointerEvents="none" />
        {data.map((d, i) => {
          const h = Math.max(d.value > 0 ? 4 : 0, (d.value / max) * (height - 8));
          const on = i === active;
          return (
            <Pressable key={d.label + i} onPress={() => setActive(i)} style={{ flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center' }} hitSlop={4}>
              <View
                style={{
                  width: '58%',
                  maxWidth: 30,
                  height: h,
                  backgroundColor: c.text,
                  opacity: on ? 1 : 0.28,
                  borderTopLeftRadius: 4,
                  borderTopRightRadius: 4,
                }}
              />
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', marginTop: 8, gap: 2 }}>
        {data.map((d, i) => (
          <Txt key={d.label + i} variant="caption" center color={i === active ? c.text : c.muted} style={{ flex: 1, fontSize: 11 }}>
            {d.label}
          </Txt>
        ))}
      </View>
      <Txt variant="caption" muted style={{ marginTop: 6, fontSize: 11 }}>
        {data.some((d) => d.value > 0) ? `Peak ${format(max)} · tap a bar for details` : 'No sales in this period yet'}
      </Txt>
    </View>
  );
}
