import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Image } from '../../components/Img';
import { router } from '../../navigation/router';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../context/StoreContext';
import { useToast } from '../../context/ToastContext';
import { priceBreakdown, removeFromCart, setCartQty, SHIPPING_FREE_ABOVE } from '../../lib/api';
import { money } from '../../lib/format';
import { Button, Divider, EmptyState, IconButton, PageTitle, Screen, Stepper, Txt } from '../../components/ui';
import { RADIUS } from '../../theme/palettes';

export default function Cart() {
  const { c } = useTheme();
  const { user } = useAuth();
  const { cart, cartCount } = useStore();
  const toast = useToast();

  const purchasable = cart.filter((l) => l.available);
  const totals = priceBreakdown(purchasable.map((l) => ({ price: l.price, qty: Math.min(l.qty, l.stock) })));
  const hasProblems = cart.some((l) => !l.available || l.qty > l.stock);
  const toFree = SHIPPING_FREE_ABOVE - totals.subtotal;

  const changeQty = async (line, qty) => {
    try {
      await setCartQty(user.uid, line.productId, qty);
      if (qty <= 0) toast('Removed from cart', 'info');
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  if (cart.length === 0) {
    return (
      <Screen>
        <PageTitle title="Cart" />
        <EmptyState icon="shopping-bag" title="Your cart is empty" message="Looks like you haven't added anything yet." action="Start shopping" onAction={() => router.push('/customer/shop')} />
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={{ flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center' }}>
        <PageTitle overline={`${cartCount} item${cartCount === 1 ? '' : 's'}`} title="Cart" />
        <FlatList
          data={cart}
          keyExtractor={(l) => l.productId}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 20 }}
          ItemSeparatorComponent={CartSeparator}
          renderItem={({ item }) => (
            <View style={{ flexDirection: 'row', gap: 14 }}>
              <Pressable onPress={() => router.push(`/product/${item.productId}`)} style={[styles.thumb, { backgroundColor: c.imageBg }]}>
                <Image source={item.image} style={{ width: '100%', height: '100%' }} contentFit="cover" />
              </Pressable>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                  <View style={{ flex: 1 }}>
                    <Txt variant="caption" muted>
                      {item.brand}
                    </Txt>
                    <Txt weight="medium" numberOfLines={2}>
                      {item.name}
                    </Txt>
                  </View>
                  <IconButton icon="trash-2" size={32} iconSize={16} color={c.muted} onPress={() => removeFromCart(user.uid, item.productId).then(() => toast('Removed from cart', 'info'))} />
                </View>
                {!item.available ? (
                  <Txt variant="small" color={c.danger} style={{ marginTop: 6 }}>
                    Out of stock — remove to continue
                  </Txt>
                ) : item.qty > item.stock ? (
                  <Txt variant="small" color={c.warning} style={{ marginTop: 6 }}>
                    Only {item.stock} left — quantity will be adjusted
                  </Txt>
                ) : null}
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
                  <Txt weight="semibold">{money(item.price * item.qty)}</Txt>
                  {item.available && (
                    <Stepper small value={item.qty} max={Math.min(item.stock, 10)} onChange={(q) => changeQty(item, q)} />
                  )}
                </View>
              </View>
            </View>
          )}
        />

        <View style={[styles.summary, { borderTopColor: c.border, backgroundColor: c.bg }]}>
          {toFree > 0 && totals.subtotal > 0 && (
            <View style={{ marginBottom: 14 }}>
              <Txt variant="small" color={c.textSoft}>
                Add {money(toFree)} more for free delivery
              </Txt>
              <View style={{ height: 4, borderRadius: 2, backgroundColor: c.surface, marginTop: 8 }}>
                <View style={{ height: 4, borderRadius: 2, backgroundColor: c.text, width: `${Math.min(100, (totals.subtotal / SHIPPING_FREE_ABOVE) * 100)}%` }} />
              </View>
            </View>
          )}
          <Row label="Subtotal" value={money(totals.subtotal)} />
          <Row label="Delivery" value={totals.shipping ? money(totals.shipping) : 'Free'} />
          <Row label="Total" value={money(totals.total)} bold />
          <Txt variant="caption" muted style={{ marginBottom: 14 }}>
            Inclusive of GST ({money(totals.tax)})
          </Txt>
          <Button
            title="Checkout"
            iconRight="arrow-right"
            disabled={purchasable.length === 0}
            onPress={() => {
              if (hasProblems) toast('Some items changed — we’ll only check out what’s available.', 'info');
              router.push('/checkout');
            }}
          />
        </View>
      </View>
    </Screen>
  );
}

const CartSeparator = () => <Divider style={{ marginVertical: 16 }} />;

function Row({ label, value, bold }: any) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
      <Txt variant={bold ? 'h3' : 'body'} muted={!bold}>
        {label}
      </Txt>
      <Txt variant={bold ? 'h3' : 'body'} weight={bold ? 'bold' : 'medium'}>
        {value}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  thumb: { width: 88, height: 88, borderRadius: RADIUS.md, overflow: 'hidden' },
  summary: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16, borderTopWidth: StyleSheet.hairlineWidth },
});
