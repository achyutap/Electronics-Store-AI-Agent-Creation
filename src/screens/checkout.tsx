import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Image } from '../components/Img';
import { Redirect, router } from '../navigation/router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '../components/Icon';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import { placeOrder, priceBreakdown, updateMyProfile } from '../lib/api';
import { money } from '../lib/format';
import { Button, Divider, Input, Loader, Screen, TopBar, Txt, tap } from '../components/ui';
import { RADIUS } from '../theme/palettes';

const PAYMENTS = [
  { key: 'upi', label: 'UPI', sub: 'GPay, PhonePe, Paytm', icon: 'smartphone' },
  { key: 'card', label: 'Credit / Debit card', sub: 'Visa, Mastercard, RuPay', icon: 'credit-card' },
  { key: 'cod', label: 'Cash on delivery', sub: 'Pay when it arrives', icon: 'dollar-sign' },
];

export default function Checkout() {
  const { c } = useTheme();
  const { user, profile, role, initializing } = useAuth();
  const { cart } = useStore();
  const toast = useToast();
  const insets = useSafeAreaInsets();

  const saved = profile?.address || {};
  const [addr, setAddr] = useState({
    fullName: saved.fullName || profile?.name || '',
    phone: saved.phone || profile?.phone || '',
    line1: saved.line1 || '',
    line2: saved.line2 || '',
    city: saved.city || '',
    state: saved.state || '',
    pincode: saved.pincode || '',
  });
  const [saveAddr, setSaveAddr] = useState(true);
  const [payment, setPayment] = useState('upi');
  const [upiId, setUpiId] = useState('');
  const [card, setCard] = useState({ number: '', exp: '', cvv: '' });
  const [errors, setErrors] = useState<any>({});
  const [stage, setStage] = useState(null); // null | 'paying' | 'placing'

  if (initializing) return <Loader />;
  if (!user || role !== 'customer') return <Redirect href="/" />;

  const lines = cart.filter((l) => l.available).map((l) => ({ ...l, qty: Math.min(l.qty, l.stock) }));
  if (lines.length === 0 && !stage) return <Redirect href="/customer/cart" />;
  const totals = priceBreakdown(lines);
  const set = (k) => (v) => setAddr((a) => ({ ...a, [k]: v }));

  function validate() {
    const e: any = {};
    if (addr.fullName.trim().length < 2) e.fullName = 'Required';
    if (!/^\+?[0-9 ]{10,14}$/.test(addr.phone.trim())) e.phone = 'Enter a valid phone';
    if (addr.line1.trim().length < 4) e.line1 = 'Enter house / street';
    if (!addr.city.trim()) e.city = 'Required';
    if (!addr.state.trim()) e.state = 'Required';
    if (!/^[1-9][0-9]{5}$/.test(addr.pincode.trim())) e.pincode = '6-digit PIN';
    if (payment === 'upi' && !/^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(upiId.trim())) e.upi = 'Enter a UPI ID like name@okbank';
    if (payment === 'card') {
      if (card.number.replace(/\s/g, '').length < 16) e.cardNumber = '16 digits';
      if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(card.exp)) e.cardExp = 'MM/YY';
      if (!/^\d{3}$/.test(card.cvv)) e.cardCvv = '3 digits';
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function submit() {
    if (!validate()) return toast('Please fix the highlighted fields', 'error');
    try {
      if (payment !== 'cod') {
        setStage('paying');
        await new Promise<void>((r) => setTimeout(r, 1400)); // simulated gateway
      }
      setStage('placing');
      const address = Object.fromEntries(Object.entries(addr).map(([k, v]) => [k, v.trim()]));
      if (saveAddr) updateMyProfile(user.uid, { address }).catch(() => {});
      const { id, orderNo } = await placeOrder({ user, profile, cartItems: lines, address, paymentMethod: payment });
      router.replace({ pathname: '/order-success', params: { id, orderNo } });
    } catch (e) {
      setStage(null);
      toast(e.message || 'Could not place order', 'error');
    }
  }

  const fmtCard = (v) => v.replace(/\D/g, '').slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 ');
  const fmtExp = (v) => {
    const d = v.replace(/\D/g, '').slice(0, 4);
    return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
  };

  return (
    <Screen>
      <TopBar title="Checkout" subtitle={`${lines.length} product${lines.length === 1 ? '' : 's'}`} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingBottom: 40, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
          <Step n={1} title="Delivery address" />
          <Input label="Full name" value={addr.fullName} onChangeText={set('fullName')} error={errors.fullName} />
          <Input label="Phone" keyboardType="phone-pad" value={addr.phone} onChangeText={set('phone')} error={errors.phone} />
          <Input label="House no., building, street" value={addr.line1} onChangeText={set('line1')} error={errors.line1} />
          <Input label="Area, landmark (optional)" value={addr.line2} onChangeText={set('line2')} />
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Input label="City" value={addr.city} onChangeText={set('city')} error={errors.city} style={{ flex: 1 }} />
            <Input label="PIN code" keyboardType="number-pad" maxLength={6} value={addr.pincode} onChangeText={set('pincode')} error={errors.pincode} style={{ flex: 1 }} />
          </View>
          <Input label="State" value={addr.state} onChangeText={set('state')} error={errors.state} />
          <Pressable onPress={() => { tap(); setSaveAddr(!saveAddr); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: -2 }}>
            <Feather name={saveAddr ? 'check-square' : 'square'} size={18} color={c.text} />
            <Txt variant="small">Save this address to my profile</Txt>
          </Pressable>

          <Step n={2} title="Payment" style={{ marginTop: 32 }} />
          <View style={{ gap: 10 }}>
            {PAYMENTS.map((p) => {
              const on = payment === p.key;
              return (
                <Pressable
                  key={p.key}
                  onPress={() => { tap(); setPayment(p.key); }}
                  style={[styles.pay, { borderColor: on ? c.text : c.border, backgroundColor: c.card }]}
                >
                  <View style={[styles.payIcon, { backgroundColor: c.surface }]}>
                    <Feather name={p.icon} size={18} color={c.text} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt weight="semibold">{p.label}</Txt>
                    <Txt variant="caption" muted>
                      {p.sub}
                    </Txt>
                  </View>
                  <View style={[styles.radio, { borderColor: on ? c.text : c.border }]}>
                    {on && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.text }} />}
                  </View>
                </Pressable>
              );
            })}
          </View>
          {payment === 'upi' && (
            <Input label="UPI ID" placeholder="yourname@okbank" autoCapitalize="none" value={upiId} onChangeText={setUpiId} error={errors.upi} style={{ marginTop: 16 }} />
          )}
          {payment === 'card' && (
            <View style={{ marginTop: 16 }}>
              <Input label="Card number" placeholder="4242 4242 4242 4242" keyboardType="number-pad" value={card.number} onChangeText={(v) => setCard({ ...card, number: fmtCard(v) })} error={errors.cardNumber} icon="credit-card" />
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <Input label="Expiry" placeholder="MM/YY" keyboardType="number-pad" value={card.exp} onChangeText={(v) => setCard({ ...card, exp: fmtExp(v) })} error={errors.cardExp} style={{ flex: 1 }} />
                <Input label="CVV" placeholder="123" keyboardType="number-pad" secure maxLength={3} value={card.cvv} onChangeText={(v) => setCard({ ...card, cvv: v.replace(/\D/g, '') })} error={errors.cardCvv} style={{ flex: 1 }} />
              </View>
            </View>
          )}
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 4 }}>
            <Feather name="info" size={13} color={c.muted} />
            <Txt variant="caption" muted style={{ flex: 1 }}>
              Demo checkout. Payments are simulated and nothing is charged.
            </Txt>
          </View>

          <Step n={3} title="Review" style={{ marginTop: 32 }} />
          <View style={{ borderRadius: RADIUS.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, padding: 16, backgroundColor: c.card }}>
            {lines.map((l) => (
              <View key={l.productId} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                <View style={{ width: 44, height: 44, borderRadius: 10, overflow: 'hidden', backgroundColor: c.imageBg }}>
                  <Image source={l.image} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                </View>
                <Txt variant="small" style={{ flex: 1 }} numberOfLines={2}>
                  {l.name} <Txt variant="small" muted>× {l.qty}</Txt>
                </Txt>
                <Txt variant="small" weight="semibold">
                  {money(l.price * l.qty)}
                </Txt>
              </View>
            ))}
            <Divider style={{ marginVertical: 6 }} />
            <SumRow label="Subtotal" value={money(totals.subtotal)} />
            <SumRow label="Delivery" value={totals.shipping ? money(totals.shipping) : 'Free'} />
            <SumRow label="GST (included)" value={money(totals.tax)} />
            <Divider style={{ marginVertical: 8 }} />
            <SumRow label="Total" value={money(totals.total)} bold />
          </View>
        </ScrollView>

        <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: Math.max(insets.bottom, 14), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }}>
          <Button
            title={stage === 'paying' ? 'Processing payment…' : stage === 'placing' ? 'Placing order…' : payment === 'cod' ? `Place order · ${money(totals.total)}` : `Pay ${money(totals.total)}`}
            onPress={submit}
            loading={!!stage}
            style={{ maxWidth: 680, alignSelf: 'center', width: '100%' }}
          />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

function Step({ n, title, style }: any) {
  const { c } = useTheme();
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 }, style]}>
      <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: c.text, alignItems: 'center', justifyContent: 'center' }}>
        <Txt variant="caption" weight="bold" color={c.bg}>
          {n}
        </Txt>
      </View>
      <Txt variant="h3">{title}</Txt>
    </View>
  );
}

function SumRow({ label, value, bold }: any) {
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
  pay: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: RADIUS.lg, borderWidth: 1 },
  payIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
