import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Image } from '../../components/Img';
import { router } from '../../navigation/router';
import { Feather } from '../../components/Icon';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../context/StoreContext';
import { useStaffData } from '../../context/StaffData';
import { useToast } from '../../context/ToastContext';
import { countCustomers, seedCatalog } from '../../lib/api';
import { lowStockLimit, money, toDate } from '../../lib/format';
import BarChart from '../../components/BarChart';
import OrderCard from '../../components/OrderCard';
import { Button, Card, IconButton, Loader, Screen, SectionHeader, Txt } from '../../components/ui';
import { RADIUS } from '../../theme/palettes';

const DAY = 86400000;
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default function Dashboard() {
  const { c, isDark, toggleDark } = useTheme();
  const { profile, role } = useAuth();
  const { products, productsLoading } = useStore();
  const { orders, assistantEnabled } = useStaffData();
  const toast = useToast();
  const isOwner = role === 'owner';
  const [customers, setCustomers] = useState(null);
  const [seeding, setSeeding] = useState(false);

  useEffect(() => {
    countCustomers().then(setCustomers).catch(() => setCustomers(0));
  }, [orders?.length]);

  const stats = useMemo(() => {
    if (!orders) return null;
    const valid = orders.filter((o) => o.status !== 'cancelled');
    const startToday = new Date();
    startToday.setHours(0, 0, 0, 0);
    const t0 = startToday.getTime();
    const revenue = valid.reduce((s, o) => s + o.total, 0);
    const todays = valid.filter((o) => (toDate(o.createdAt)?.getTime() ?? t0) >= t0); // pending server time = today

    const days = [...Array(7)].map((_, i) => {
      const start = t0 - (6 - i) * DAY;
      const d = new Date(start);
      const inDay = valid.filter((o) => {
        const t = toDate(o.createdAt)?.getTime() ?? t0 + 1;
        return t >= start && t < start + DAY;
      });
      return {
        label: i === 6 ? 'Today' : WD[d.getDay()],
        full: `${d.getDate()} ${MO[d.getMonth()]} · ${inDay.length} order${inDay.length === 1 ? '' : 's'}`,
        revenue: inDay.reduce((s, o) => s + o.total, 0),
        count: inDay.length,
      };
    });

    const soldMap = {};
    valid.forEach((o) => o.items.forEach((it) => (soldMap[it.productId] = (soldMap[it.productId] || 0) + it.qty)));

    return {
      revenue,
      todayRevenue: todays.reduce((s, o) => s + o.total, 0),
      todayCount: todays.length,
      orderCount: valid.length,
      aov: valid.length ? revenue / valid.length : 0,
      pending: orders.filter((o) => o.status === 'placed'),
      inProgress: orders.filter((o) => ['confirmed', 'packed', 'shipped'].includes(o.status)).length,
      days,
      soldMap,
    };
  }, [orders]);

  const lowStock = useMemo(() => products.filter((p) => p.stock <= lowStockLimit(p)).sort((a, b) => a.stock - b.stock), [products]);
  const topSellers = useMemo(() => {
    if (!stats) return [];
    return products
      .map((p) => ({ ...p, unitsSold: stats.soldMap[p.id] || 0 }))
      .filter((p) => p.unitsSold > 0)
      .sort((a, b) => b.unitsSold - a.unitsSold)
      .slice(0, 5);
  }, [products, stats]);

  if (!stats || productsLoading) return <Loader />;

  // A suggestion that fits the current state of the store.
  const askPrompt = lowStock.length > 0
    ? 'Which products need reordering?'
    : stats.pending.length > 0
      ? 'How many orders are waiting to be packed?'
      : 'Revenue by category, last 30 days, as a chart';

  async function seed() {
    setSeeding(true);
    try {
      const n = await seedCatalog();
      toast(n ? `Added ${n} demo products` : 'Demo catalogue already loaded', n ? 'success' : 'info');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSeeding(false);
    }
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: 40, width: '100%', maxWidth: 860, alignSelf: 'center' }} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Txt variant="overline" muted>
              {isOwner ? 'Owner console' : `Staff · ${profile.position || 'Employee'}`}
            </Txt>
            <Txt variant="h1" style={{ marginTop: 4 }}>
              Hi, {profile.name.split(' ')[0]}
            </Txt>
          </View>
          <IconButton icon={isDark ? 'sun' : 'moon'} filled onPress={toggleDark} />
        </View>

        {products.length === 0 && (
          <Card style={{ marginHorizontal: 20, marginBottom: 20, backgroundColor: c.accentSoft, borderColor: c.accentSoft }}>
            <Txt variant="h3">Your store has no products yet</Txt>
            <Txt variant="small" color={c.textSoft} style={{ marginTop: 6, marginBottom: 14 }}>
              Load the 36-item demo catalogue with real photos, or add products one by one from Inventory.
            </Txt>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button title="Load demo catalogue" icon="download" size="md" loading={seeding} onPress={seed} style={{ flex: 1 }} />
              <Button title="Add product" variant="outline" size="md" full={false} onPress={() => router.push('/product-form')} />
            </View>
          </Card>
        )}

        {/* KPI tiles */}
        <View style={styles.tiles}>
          {isOwner ? (
            <>
              <Tile label="Revenue" value={money(stats.revenue)} sub={`${money(stats.todayRevenue)} today`} icon="trending-up" />
              <Tile label="Orders" value={String(stats.orderCount)} sub={`${stats.todayCount} today`} icon="shopping-bag" />
              <Tile label="Avg. order" value={money(stats.aov)} sub="excl. cancelled" icon="bar-chart-2" />
              <Tile label="Customers" value={customers == null ? '—' : String(customers)} sub="registered" icon="users" />
            </>
          ) : (
            <>
              <Tile label="New orders" value={String(stats.pending.length)} sub="awaiting confirmation" icon="inbox" onPress={() => router.push('/staff/orders')} />
              <Tile label="In progress" value={String(stats.inProgress)} sub="confirmed → shipped" icon="truck" onPress={() => router.push('/staff/orders')} />
              <Tile label="Today" value={String(stats.todayCount)} sub="orders placed" icon="calendar" />
              <Tile label="Low stock" value={String(lowStock.length)} sub="at or below reorder level" icon="alert-triangle" onPress={() => router.push('/staff/inventory')} />
            </>
          )}
        </View>

        {/* Ask the Assistant (only when this user may use it) */}
        {assistantEnabled && products.length > 0 && (
          <Card
            onPress={() => router.push({ pathname: '/staff/assistant', params: { prompt: askPrompt, nonce: String(Date.now()) } })}
            style={{ marginHorizontal: 20, marginBottom: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}
          >
            <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Feather name="sparkles" size={18} color={c.text} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt weight="semibold">Ask the Assistant</Txt>
              <Txt variant="caption" muted numberOfLines={1} style={{ marginTop: 2 }}>
                “{askPrompt}”
              </Txt>
            </View>
            <Feather name="chevron-right" size={18} color={c.muted} />
          </Card>
        )}

        {/* Chart */}
        <Card style={{ marginHorizontal: 20, marginTop: 6 }}>
          <Txt variant="overline" muted style={{ marginBottom: 10 }}>
            {isOwner ? 'Revenue · last 7 days' : 'Orders · last 7 days'}
          </Txt>
          <BarChart
            data={stats.days.map((d) => ({ label: d.label, full: d.full, value: isOwner ? d.revenue : d.count }))}
            format={isOwner ? money : (v) => `${v} order${v === 1 ? '' : 's'}`}
          />
        </Card>

        {/* Needs attention */}
        <SectionHeader title={`Needs attention (${stats.pending.length})`} action="All orders" onAction={() => router.push('/staff/orders')} style={{ marginTop: 28 }} />
        <View style={{ paddingHorizontal: 20, gap: 12 }}>
          {stats.pending.length === 0 ? (
            <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Feather name="check-circle" size={18} color={c.success} />
              <Txt variant="small" color={c.textSoft}>
                All caught up. No new orders waiting.
              </Txt>
            </Card>
          ) : (
            stats.pending.slice(0, 4).map((o) => <OrderCard key={o.id} order={o} showCustomer />)
          )}
        </View>

        {/* Low stock */}
        {lowStock.length > 0 && (
          <>
            <SectionHeader title="Running low" action="Inventory" onAction={() => router.push('/staff/inventory')} style={{ marginTop: 28 }} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}>
              {lowStock.slice(0, 10).map((p) => (
                <Pressable key={p.id} onPress={() => router.push({ pathname: '/product-form', params: { id: p.id } })} style={[styles.low, { backgroundColor: c.card, borderColor: c.border }]}>
                  <View style={{ height: 80, borderRadius: 10, overflow: 'hidden', backgroundColor: c.imageBg }}>
                    <Image source={p.images?.[0]} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                  </View>
                  <Txt variant="caption" numberOfLines={1} style={{ marginTop: 8 }}>
                    {p.name}
                  </Txt>
                  <Txt variant="small" weight="semibold" color={p.stock === 0 ? c.danger : c.warning}>
                    {p.stock === 0 ? 'Out of stock' : `${p.stock} left`}
                  </Txt>
                </Pressable>
              ))}
            </ScrollView>
          </>
        )}

        {/* Top sellers – owner */}
        {isOwner && topSellers.length > 0 && (
          <>
            <SectionHeader title="Top sellers" style={{ marginTop: 28 }} />
            <Card style={{ marginHorizontal: 20 }} padded={false}>
              {topSellers.map((p, i) => (
                <View key={p.id} style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
                  <Txt weight="bold" muted style={{ width: 18 }}>
                    {i + 1}
                  </Txt>
                  <View style={{ width: 40, height: 40, borderRadius: 10, overflow: 'hidden', backgroundColor: c.imageBg }}>
                    <Image source={p.images?.[0]} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                  </View>
                  <Txt variant="small" weight="medium" style={{ flex: 1 }} numberOfLines={1}>
                    {p.name}
                  </Txt>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Txt variant="small" weight="semibold">
                      {p.unitsSold} sold
                    </Txt>
                    <Txt variant="caption" muted>
                      {money(p.unitsSold * p.price)}
                    </Txt>
                  </View>
                </View>
              ))}
            </Card>
          </>
        )}

        {isOwner && products.length > 0 && (
          <Button title="Load demo catalogue again" variant="ghost" size="sm" icon="download" loading={seeding} onPress={seed} style={{ marginTop: 24, alignSelf: 'center' }} full={false} />
        )}
      </ScrollView>
    </Screen>
  );
}

function Tile({ label, value, sub, icon, onPress }: any) {
  const { c } = useTheme();
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.8 : 1 }]}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Txt variant="caption" muted>
          {label}
        </Txt>
        <Feather name={icon} size={14} color={c.muted} />
      </View>
      <Txt variant="h2" style={{ marginTop: 10 }} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Txt>
      <Txt variant="caption" muted style={{ marginTop: 2 }} numberOfLines={1}>
        {sub}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 20 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 20, gap: 12, marginBottom: 12 },
  tile: { flexGrow: 1, flexBasis: '45%', padding: 14, borderRadius: RADIUS.lg, borderWidth: StyleSheet.hairlineWidth },
  low: { width: 130, padding: 8, borderRadius: RADIUS.lg, borderWidth: StyleSheet.hairlineWidth },
});
