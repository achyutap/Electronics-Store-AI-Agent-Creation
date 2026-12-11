import { useEffect, useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';
import { router } from '../../navigation/router';
import { useAuth } from '../../context/AuthContext';
import { subscribeMyOrders } from '../../lib/api';
import OrderCard from '../../components/OrderCard';
import { EmptyState, Loader, PageTitle, Screen, Segmented } from '../../components/ui';

export default function MyOrders() {
  const { user } = useAuth();
  const [orders, setOrders] = useState(null);
  const [tab, setTab] = useState('active');

  useEffect(() => subscribeMyOrders(user.uid, setOrders, () => setOrders([])), [user.uid]);

  const list = useMemo(() => {
    if (!orders) return [];
    const done = ['delivered', 'cancelled'];
    return orders.filter((o) => (tab === 'active' ? !done.includes(o.status) : done.includes(o.status)));
  }, [orders, tab]);

  if (!orders) return <Loader />;

  return (
    <Screen>
      <View style={{ flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center' }}>
        <PageTitle title="Orders" />
        <Segmented
          style={{ marginHorizontal: 20, marginBottom: 16 }}
          value={tab}
          onChange={setTab}
          options={[
            { key: 'active', label: `Active (${orders.filter((o) => !['delivered', 'cancelled'].includes(o.status)).length})` },
            { key: 'past', label: 'Completed' },
          ]}
        />
        <FlatList
          data={list}
          keyExtractor={(o) => o.id}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 30, gap: 12 }}
          renderItem={({ item }) => <OrderCard order={item} />}
          ListEmptyComponent={
            tab === 'active' ? (
              <EmptyState icon="package" title="No active orders" message="When you place an order, you can track it here." action="Browse products" onAction={() => router.push('/customer/shop')} />
            ) : (
              <EmptyState icon="archive" title="Nothing here yet" message="Delivered and cancelled orders show up here." />
            )
          }
        />
      </View>
    </Screen>
  );
}
