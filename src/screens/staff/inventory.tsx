import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Image } from '../../components/Img';
import { router } from '../../navigation/router';
import { Feather } from '../../components/Icon';
import { useTheme } from '../../context/ThemeContext';
import { useStore } from '../../context/StoreContext';
import { useToast } from '../../context/ToastContext';
import { adjustStock } from '../../lib/api';
import { categoryLabel } from '../../lib/catalog';
import { isLowStock, lowStockLimit, money } from '../../lib/format';
import { Divider, EmptyState, IconButton, Loader, PageTitle, Screen, Segmented, Txt, tap } from '../../components/ui';
import { RADIUS } from '../../theme/palettes';

export default function Inventory() {
  const { c } = useTheme();
  const { products, productsLoading } = useStore();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [view, setView] = useState('all');

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return products
      .filter((p) => (view === 'low' ? isLowStock(p) : view === 'out' ? p.stock <= 0 : true))
      .filter((p) => !term || `${p.name} ${p.brand} ${p.category}`.toLowerCase().includes(term))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products, q, view]);

  const units = products.reduce((s, p) => s + (p.stock || 0), 0);
  const value = products.reduce((s, p) => s + (p.stock || 0) * p.price, 0);

  if (productsLoading) return <Loader />;

  const bump = async (p, d) => {
    if (p.stock + d < 0) return;
    try {
      await adjustStock(p.id, d);
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <Screen>
      <View style={{ flex: 1, width: '100%', maxWidth: 860, alignSelf: 'center' }}>
        <PageTitle
          overline={`${products.length} products · ${units} units · ${money(value)}`}
          title="Inventory"
        />
        <View style={{ marginHorizontal: 20, height: 46, borderRadius: RADIUS.md, backgroundColor: c.surface, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 10 }}>
          <Feather name="search" size={17} color={c.muted} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search inventory"
            placeholderTextColor={c.muted}
            style={[{ flex: 1, height: 46, color: c.text, fontSize: 14 }]}
          />
        </View>
        <Segmented
          style={{ marginHorizontal: 20, marginTop: 12, marginBottom: 8 }}
          value={view}
          onChange={setView}
          options={[
            { key: 'all', label: 'All' },
            { key: 'low', label: `Low (${products.filter(isLowStock).length})` },
            { key: 'out', label: `Out (${products.filter((p) => p.stock <= 0).length})` },
          ]}
        />
        <FlatList
          data={list}
          keyExtractor={(p) => p.id}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 100 }}
          ItemSeparatorComponent={Divider}
          renderItem={({ item: p }) => (
            <Pressable
              onPress={() => router.push({ pathname: '/product-form', params: { id: p.id } })}
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, opacity: pressed ? 0.7 : 1 }]}
            >
              <View style={{ width: 54, height: 54, borderRadius: 12, overflow: 'hidden', backgroundColor: c.imageBg }}>
                <Image source={p.images?.[0]} style={{ width: '100%', height: '100%' }} contentFit="cover" />
              </View>
              <View style={{ flex: 1 }}>
                <Txt variant="small" weight="medium" numberOfLines={1}>
                  {p.name}
                </Txt>
                <Txt variant="caption" muted numberOfLines={1}>
                  {p.brand} · {categoryLabel(p.category)} · {money(p.price)}
                </Txt>
                <Txt variant="caption" weight="semibold" color={p.stock <= 0 ? c.danger : p.stock <= lowStockLimit(p) ? c.warning : c.success} style={{ marginTop: 2 }}>
                  {p.stock <= 0 ? 'Out of stock' : `${p.stock} in stock`}
                  <Txt variant="caption" muted>
                    {'  ·  '}
                    {p.sold || 0} sold
                  </Txt>
                </Txt>
              </View>
              <View style={[styles.stepper, { borderColor: c.border }]}>
                <IconButton icon="minus" size={30} iconSize={14} color={p.stock <= 0 ? c.border : c.text} onPress={() => bump(p, -1)} />
                <Txt variant="small" weight="semibold" style={{ minWidth: 24, textAlign: 'center' }}>
                  {p.stock}
                </Txt>
                <IconButton icon="plus" size={30} iconSize={14} onPress={() => bump(p, 1)} />
              </View>
            </Pressable>
          )}
          ListEmptyComponent={<EmptyState icon="layers" title="No products" message={products.length ? 'Nothing matches this filter.' : 'Add your first product or load the demo catalogue from Overview.'} />}
        />
      </View>
      <Fab onPress={() => router.push('/product-form')} />
    </Screen>
  );
}

function Fab({ onPress }: any) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        styles.fab,
        { backgroundColor: c.primary, bottom: 16, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <Feather name="plus" size={18} color={c.onPrimary} />
      <Txt weight="semibold" color={c.onPrimary}>
        Add product
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: RADIUS.pill },
  fab: {
    position: 'absolute',
    right: 20,
    height: 50,
    paddingHorizontal: 20,
    borderRadius: 25,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
});
