import { useMemo, useState } from 'react';
import { FlatList, ScrollView, TextInput, View } from 'react-native';
import { Feather } from '../../components/Icon';
import { useTheme } from '../../context/ThemeContext';
import { useStaffData } from '../../context/StaffData';
import { STATUS_LABEL } from '../../lib/api';
import OrderCard from '../../components/OrderCard';
import { Chip, EmptyState, Loader, PageTitle, Screen } from '../../components/ui';
import { RADIUS } from '../../theme/palettes';

const FILTERS = ['all', 'placed', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'];

export default function StaffOrders() {
  const { c } = useTheme();
  const { orders } = useStaffData();
  const [filter, setFilter] = useState('placed');
  const [q, setQ] = useState('');

  const counts = useMemo(() => {
    const m = { all: orders?.length || 0 };
    (orders || []).forEach((o) => (m[o.status] = (m[o.status] || 0) + 1));
    return m;
  }, [orders]);

  const list = useMemo(() => {
    if (!orders) return [];
    const term = q.trim().toLowerCase();
    return orders.filter(
      (o) =>
        (filter === 'all' || o.status === filter) &&
        (!term ||
          o.orderNo.toLowerCase().includes(term) ||
          (o.customer?.name || '').toLowerCase().includes(term) ||
          (o.customer?.email || '').toLowerCase().includes(term))
    );
  }, [orders, filter, q]);

  if (!orders) return <Loader />;

  return (
    <Screen>
      <View style={{ flex: 1, width: '100%', maxWidth: 860, alignSelf: 'center' }}>
        <PageTitle overline={`${orders.length} total`} title="Orders" />
        <View style={{ marginHorizontal: 20, height: 46, borderRadius: RADIUS.md, backgroundColor: c.surface, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 10 }}>
          <Feather name="search" size={17} color={c.muted} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Order number, customer name or email"
            placeholderTextColor={c.muted}
            autoCapitalize="none"
            style={[{ flex: 1, height: 46, color: c.text, fontSize: 14 }]}
          />
        </View>
        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 14, gap: 8 }}>
            {FILTERS.map((f) => (
              <Chip key={f} label={`${f === 'all' ? 'All' : STATUS_LABEL[f]} ${counts[f] || 0}`} active={filter === f} onPress={() => setFilter(f)} />
            ))}
          </ScrollView>
        </View>
        <FlatList
          data={list}
          keyExtractor={(o) => o.id}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 30, gap: 12 }}
          renderItem={({ item }) => <OrderCard order={item} showCustomer />}
          ListEmptyComponent={
            <EmptyState icon="inbox" title={filter === 'placed' ? 'No new orders' : 'No orders here'} message={filter === 'placed' ? 'New customer orders will appear here in real time.' : 'Try a different filter.'} />
          }
        />
      </View>
    </Screen>
  );
}
