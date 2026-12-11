import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from './Img';
import { router } from '../navigation/router';
import { Ionicons } from './Icon';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import { toggleWishlist } from '../lib/api';
import { money, discountPct } from '../lib/format';
import { RADIUS } from '../theme/palettes';
import { Txt, tap } from './ui';

export function Price({ price, mrp, size = 'md' }: any) {
  const { c } = useTheme();
  const off = discountPct(price, mrp);
  const big = size === 'lg';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
      <Txt variant={big ? 'h1' : 'h3'}>{money(price)}</Txt>
      {off > 0 && (
        <>
          <Txt variant={big ? 'body' : 'caption'} muted style={{ textDecorationLine: 'line-through' }}>
            {money(mrp)}
          </Txt>
          <Txt variant={big ? 'body' : 'caption'} weight="semibold" color={c.success}>
            {off}% off
          </Txt>
        </>
      )}
    </View>
  );
}

export function WishButton({ productId, style, size = 34 }: any) {
  const { c } = useTheme();
  const { user, role } = useAuth();
  const { isWished } = useStore();
  const toast = useToast();
  if (role !== 'customer') return null;
  const on = isWished(productId);
  return (
    <Pressable
      hitSlop={8}
      onPress={async () => {
        tap();
        try {
          await toggleWishlist(user.uid, productId, !on);
          toast(on ? 'Removed from wishlist' : 'Saved to wishlist', 'info');
        } catch (e) {
          toast(e.message, 'error');
        }
      }}
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: c.card,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: c.border,
        },
        style,
      ]}
    >
      <Ionicons name={on ? 'heart' : 'heart-outline'} size={size * 0.5} color={on ? c.danger : c.text} />
    </Pressable>
  );
}

export default function ProductCard({ product, width, style }: any) {
  const { c } = useTheme();
  const off = discountPct(product.price, product.mrp);
  const soldOut = product.stock <= 0;
  return (
    <Pressable
      onPress={() => router.push(`/product/${product.id}`)}
      style={({ pressed }) => [{ width, opacity: pressed ? 0.88 : 1 }, style]}
    >
      <View style={[styles.imageWrap, { backgroundColor: c.imageBg }]}>
        <Image
          source={product.images?.[0]}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={250}
          recyclingKey={product.id}
        />
        {soldOut && (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay, alignItems: 'center', justifyContent: 'center' }]}>
            <Txt variant="overline" color="#fff">
              Sold out
            </Txt>
          </View>
        )}
        {off >= 10 && !soldOut && (
          <View style={[styles.offPill, { backgroundColor: c.card }]}>
            <Txt variant="caption" weight="semibold" style={{ fontSize: 11 }}>
              −{off}%
            </Txt>
          </View>
        )}
        <WishButton productId={product.id} style={styles.heart} size={32} />
      </View>
      <View style={{ paddingTop: 10, paddingHorizontal: 2, gap: 2 }}>
        <Txt variant="caption" muted numberOfLines={1}>
          {product.brand}
        </Txt>
        <Txt variant="small" weight="medium" numberOfLines={2} style={{ minHeight: 36 }}>
          {product.name}
        </Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
          <Txt weight="semibold">{money(product.price)}</Txt>
          {product.reviewCount > 0 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
              <Txt variant="caption" style={{ fontSize: 11 }}>
                ★ {Number(product.rating).toFixed(1)}
              </Txt>
            </View>
          )}
        </View>
      </View>
    </Pressable>
  );
}

/** Horizontal row card used in lists (wishlist, search results compact) */
export function ProductRow({ product, right, onPress }: any) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress || (() => router.push(`/product/${product.id}`))}
      style={({ pressed }) => ({ flexDirection: 'row', gap: 14, alignItems: 'center', opacity: pressed ? 0.85 : 1 })}
    >
      <View style={{ width: 76, height: 76, borderRadius: RADIUS.md, overflow: 'hidden', backgroundColor: c.imageBg }}>
        <Image source={product.images?.[0] || product.image} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={200} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt variant="caption" muted numberOfLines={1}>
          {product.brand}
        </Txt>
        <Txt weight="medium" numberOfLines={2}>
          {product.name}
        </Txt>
        <Txt variant="small" weight="semibold" style={{ marginTop: 2 }}>
          {money(product.price)}
        </Txt>
      </View>
      {right}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  imageWrap: { aspectRatio: 0.86, borderRadius: RADIUS.lg, overflow: 'hidden' },
  offPill: { position: 'absolute', left: 10, top: 10, paddingHorizontal: 8, height: 22, borderRadius: 6, justifyContent: 'center' },
  heart: { position: 'absolute', right: 10, top: 10 },
});
