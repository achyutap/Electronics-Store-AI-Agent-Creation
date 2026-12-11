import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from './Img';
import { router } from '../navigation/router';
import { useTheme } from '../context/ThemeContext';
import { money, relative } from '../lib/format';
import { RADIUS } from '../theme/palettes';
import { StatusBadge, Txt } from './ui';

export default function OrderCard({ order, showCustomer }: any) {
  const { c } = useTheme();
  const thumbs = order.items.slice(0, 3);
  const extra = order.items.length - thumbs.length;
  return (
    <Pressable
      onPress={() => router.push(`/order/${order.id}`)}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View>
          <Txt weight="semibold">{order.orderNo}</Txt>
          <Txt variant="caption" muted>
            {showCustomer ? `${order.customer?.name} · ` : ''}
            {relative(order.createdAt)}
          </Txt>
        </View>
        <StatusBadge status={order.status} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 14 }}>
        <View style={{ flexDirection: 'row', flex: 1 }}>
          {thumbs.map((it, i) => (
            <View
              key={it.productId + i}
              style={[styles.thumb, { backgroundColor: c.imageBg, borderColor: c.card, marginLeft: i ? -12 : 0, zIndex: 10 - i }]}
            >
              <Image source={it.image} style={{ width: '100%', height: '100%' }} contentFit="cover" />
            </View>
          ))}
          {extra > 0 && (
            <View style={[styles.thumb, { backgroundColor: c.surface, borderColor: c.card, marginLeft: -12, alignItems: 'center', justifyContent: 'center' }]}>
              <Txt variant="caption" weight="semibold">
                +{extra}
              </Txt>
            </View>
          )}
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Txt variant="caption" muted>
            {order.itemCount} item{order.itemCount === 1 ? '' : 's'}
          </Txt>
          <Txt weight="bold">{money(order.total)}</Txt>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: RADIUS.lg, borderWidth: StyleSheet.hairlineWidth, padding: 16 },
  thumb: { width: 44, height: 44, borderRadius: 12, overflow: 'hidden', borderWidth: 2 },
});
