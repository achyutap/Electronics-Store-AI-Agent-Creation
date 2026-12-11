import { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Image } from '../../components/Img';
import { router, useLocalSearchParams } from '../../navigation/router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '../../components/Icon';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { advanceOrder, cancelOrder, nextStatus, ORDER_FLOW, STATUS_LABEL, subscribeOrder } from '../../lib/api';
import { dateTime, money } from '../../lib/format';
import { confirm } from '../../components/AccountScreen';
import { Button, Card, Divider, EmptyState, Loader, Screen, StatusBadge, TopBar, Txt } from '../../components/ui';

const PAY_LABEL = { upi: 'UPI', card: 'Card', cod: 'Cash on delivery' };
const STEP_ICON = { placed: 'shopping-bag', confirmed: 'check', packed: 'package', shipped: 'truck', delivered: 'home' };

export default function OrderDetail() {
  const { id } = useLocalSearchParams();
  const { c } = useTheme();
  const { profile, role } = useAuth();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [order, setOrder] = useState(undefined);
  const [busy, setBusy] = useState(null);

  useEffect(() => subscribeOrder(id, setOrder, () => setOrder(null)), [id]);

  if (order === undefined) return <Loader />;
  if (order === null)
    return (
      <Screen>
        <TopBar title="Order" />
        <EmptyState icon="alert-circle" title="Order not found" />
      </Screen>
    );

  const isStaff = role === 'owner' || role === 'employee';
  const cancelled = order.status === 'cancelled';
  const next = nextStatus(order.status);
  const canCancel = ['placed', 'confirmed', 'packed'].includes(order.status) && (isStaff || ['placed', 'confirmed'].includes(order.status));
  const historyAt = Object.fromEntries((order.history || []).map((h) => [h.status, h]));
  const currentIdx = ORDER_FLOW.indexOf(order.status);

  async function doAdvance() {
    setBusy('advance');
    try {
      await advanceOrder(order, profile.name);
      toast(`Marked as ${STATUS_LABEL[next].toLowerCase()}`);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(null);
    }
  }

  function doCancel() {
    confirm('Cancel this order?', isStaff ? 'Stock will be returned to inventory.' : 'This cannot be undone.', async () => {
      setBusy('cancel');
      try {
        await cancelOrder(order, profile.name, isStaff ? 'Cancelled by store' : 'Cancelled by customer');
        toast('Order cancelled', 'info');
      } catch (e) {
        toast(e.message, 'error');
      } finally {
        setBusy(null);
      }
    }, 'Cancel order');
  }

  return (
    <Screen>
      <TopBar title={order.orderNo} subtitle={`Placed ${dateTime(order.createdAt)}`} right={<View style={{ paddingRight: 12 }}><StatusBadge status={order.status} /></View>} />
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 140, width: '100%', maxWidth: 760, alignSelf: 'center' }}>
        {/* Timeline */}
        <Card>
          <Txt variant="h3" style={{ marginBottom: 16 }}>
            {cancelled ? 'Order cancelled' : order.status === 'delivered' ? 'Delivered' : 'Tracking'}
          </Txt>
          {cancelled ? (
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <Feather name="x-circle" size={20} color={c.danger} />
              <View style={{ flex: 1 }}>
                <Txt variant="small">{order.cancelReason || 'This order was cancelled.'}</Txt>
                <Txt variant="caption" muted>
                  {dateTime(historyAt.cancelled?.at)} · by {historyAt.cancelled?.by}
                </Txt>
              </View>
            </View>
          ) : (
            ORDER_FLOW.map((s, i) => {
              const done = i <= currentIdx;
              const last = i === ORDER_FLOW.length - 1;
              return (
                <View key={s} style={{ flexDirection: 'row', gap: 14 }}>
                  <View style={{ alignItems: 'center' }}>
                    <View style={[styles.dot, { backgroundColor: done ? c.text : c.card, borderColor: done ? c.text : c.border }]}>
                      <Feather name={STEP_ICON[s]} size={13} color={done ? c.bg : c.muted} />
                    </View>
                    {!last && <View style={{ width: 2, flex: 1, minHeight: 18, backgroundColor: i < currentIdx ? c.text : c.border }} />}
                  </View>
                  <View style={{ flex: 1, paddingBottom: last ? 0 : 16, paddingTop: 4 }}>
                    <Txt weight={done ? 'semibold' : 'regular'} color={done ? c.text : c.muted}>
                      {STATUS_LABEL[s]}
                    </Txt>
                    {historyAt[s] && (
                      <Txt variant="caption" muted>
                        {dateTime(historyAt[s].at)}
                        {isStaff ? ` · ${historyAt[s].by}` : ''}
                      </Txt>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </Card>

        {/* Items */}
        <Txt variant="overline" muted style={{ marginTop: 26, marginBottom: 10 }}>
          Items
        </Txt>
        <Card padded={false}>
          {order.items.map((it, i) => (
            <View key={it.productId + i}>
              {i > 0 && <Divider inset={16} />}
              <Pressable onPress={() => router.push(`/product/${it.productId}`)} style={{ flexDirection: 'row', gap: 12, padding: 14, alignItems: 'center' }}>
                <View style={{ width: 56, height: 56, borderRadius: 12, overflow: 'hidden', backgroundColor: c.imageBg }}>
                  <Image source={it.image} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                </View>
                <View style={{ flex: 1 }}>
                  <Txt variant="small" weight="medium" numberOfLines={2}>
                    {it.name}
                  </Txt>
                  <Txt variant="caption" muted>
                    {money(it.price)} × {it.qty}
                  </Txt>
                </View>
                <Txt weight="semibold">{money(it.price * it.qty)}</Txt>
              </Pressable>
            </View>
          ))}
        </Card>

        {/* Payment + totals */}
        <Txt variant="overline" muted style={{ marginTop: 26, marginBottom: 10 }}>
          Payment
        </Txt>
        <Card>
          <Row label="Method" value={PAY_LABEL[order.payment?.method] || '—'} />
          <Row label="Status" value={order.payment?.status === 'paid' ? 'Paid' : 'Due on delivery'} />
          <Divider style={{ marginVertical: 10 }} />
          <Row label="Subtotal" value={money(order.subtotal)} />
          <Row label="Delivery" value={order.shipping ? money(order.shipping) : 'Free'} />
          <Row label="GST (included)" value={money(order.tax)} />
          <Divider style={{ marginVertical: 10 }} />
          <Row label="Total" value={money(order.total)} bold />
        </Card>

        {/* Address & customer */}
        <Txt variant="overline" muted style={{ marginTop: 26, marginBottom: 10 }}>
          {isStaff ? 'Customer & delivery' : 'Delivering to'}
        </Txt>
        <Card>
          <Txt weight="semibold">{order.address?.fullName}</Txt>
          <Txt variant="small" color={c.textSoft} style={{ marginTop: 4 }}>
            {[order.address?.line1, order.address?.line2, `${order.address?.city}, ${order.address?.state} ${order.address?.pincode}`].filter(Boolean).join('\n')}
          </Txt>
          <Txt variant="small" muted style={{ marginTop: 6 }}>
            {order.address?.phone}
          </Txt>
          {isStaff && (
            <>
              <Divider style={{ marginVertical: 12 }} />
              <Txt variant="small" muted>
                Account: {order.customer?.name} · {order.customer?.email}
              </Txt>
              {!!order.address?.phone && (
                <Button title="Call customer" icon="phone" variant="secondary" size="sm" full={false} style={{ marginTop: 12 }} onPress={() => Linking.openURL(`tel:${order.address.phone.replace(/\s/g, '')}`)} />
              )}
            </>
          )}
        </Card>
      </ScrollView>

      {(canCancel || (isStaff && next && !cancelled)) && (
        <View style={[styles.bar, { backgroundColor: c.bg, borderTopColor: c.border, paddingBottom: Math.max(insets.bottom, 14) }]}>
          <View style={{ flexDirection: 'row', gap: 10, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
            {canCancel && <Button title="Cancel order" variant="danger" size="md" loading={busy === 'cancel'} onPress={doCancel} style={{ flex: 1 }} />}
            {isStaff && next && !cancelled && (
              <Button title={`Mark ${STATUS_LABEL[next].toLowerCase()}`} icon={STEP_ICON[next]} size="md" loading={busy === 'advance'} onPress={doAdvance} style={{ flex: 1.4 }} />
            )}
          </View>
        </View>
      )}
    </Screen>
  );
}

function Row({ label, value, bold }: any) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginVertical: 3 }}>
      <Txt variant={bold ? 'h3' : 'small'} muted={!bold}>
        {label}
      </Txt>
      <Txt variant={bold ? 'h3' : 'small'} weight={bold ? 'bold' : 'medium'}>
        {value}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  dot: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
});
