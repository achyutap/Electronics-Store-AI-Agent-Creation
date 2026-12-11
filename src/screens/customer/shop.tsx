import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { useLocalSearchParams } from '../../navigation/router';
import { Feather } from '../../components/Icon';
import { useTheme } from '../../context/ThemeContext';
import { useStore } from '../../context/StoreContext';
import { CATEGORIES } from '../../lib/catalog';
import { discountPct } from '../../lib/format';
import ProductCard from '../../components/ProductCard';
import { Chip, EmptyState, Screen, Txt, tap } from '../../components/ui';
import { RADIUS } from '../../theme/palettes';

const SORTS = [
  { key: 'popular', label: 'Popular' },
  { key: 'new', label: 'Newest' },
  { key: 'low', label: 'Price: low' },
  { key: 'high', label: 'Price: high' },
  { key: 'discount', label: 'Discount' },
];

export default function Shop() {
  const { c } = useTheme();
  const params = useLocalSearchParams();
  const { products } = useStore();
  const { width: winW } = useWindowDimensions();
  const width = Math.min(winW, 760);
  const cardW = (width - 40 - 14) / 2;

  const [q, setQ] = useState('');
  const [category, setCategory] = useState(params.category || 'all');
  const [sort, setSort] = useState(params.sort || 'popular');
  const [inStockOnly, setInStockOnly] = useState(false);
  const inputRef = useRef(null);

  // React to navigation params (e.g. tapping a category on Home) while the tab stays mounted.
  const [seen, setSeen] = useState({ category: params.category, sort: params.sort });
  if (seen.category !== params.category || seen.sort !== params.sort) {
    setSeen({ category: params.category, sort: params.sort });
    if (params.category) setCategory(params.category);
    if (params.sort) setSort(params.sort);
  }
  useEffect(() => {
    if (params.focus) setTimeout(() => inputRef.current?.focus(), 250);
  }, [params.focus]);

  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    let list = products.filter((p) => {
      if (category !== 'all' && p.category !== category) return false;
      if (inStockOnly && p.stock <= 0) return false;
      if (!term) return true;
      return `${p.name} ${p.brand} ${p.category}`.toLowerCase().includes(term);
    });
    const by = {
      popular: (a, b) => (b.reviewCount || 0) + (b.sold || 0) * 5 - ((a.reviewCount || 0) + (a.sold || 0) * 5),
      new: (a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0),
      low: (a, b) => a.price - b.price,
      high: (a, b) => b.price - a.price,
      discount: (a, b) => discountPct(b.price, b.mrp) - discountPct(a.price, a.mrp),
    }[sort];
    return [...list].sort(by);
  }, [products, q, category, sort, inStockOnly]);

  const cycleSort = () => {
    tap();
    const i = SORTS.findIndex((s) => s.key === sort);
    setSort(SORTS[(i + 1) % SORTS.length].key);
  };

  return (
    <Screen>
      <View style={{ width, alignSelf: 'center', flex: 1 }}>
        <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
          <Txt variant="h1">Shop</Txt>
          <View style={[styles.search, { backgroundColor: c.surface }]}>
            <Feather name="search" size={18} color={c.muted} />
            <TextInput
              ref={inputRef}
              value={q}
              onChangeText={setQ}
              placeholder="Search products or brands"
              placeholderTextColor={c.muted}
              returnKeyType="search"
              style={[{ flex: 1, color: c.text, fontSize: 15, height: 48 }]}
            />
            {!!q && (
              <Pressable onPress={() => setQ('')} hitSlop={10}>
                <Feather name="x" size={18} color={c.muted} />
              </Pressable>
            )}
          </View>
        </View>

        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 8, paddingVertical: 14 }}>
            <Chip label="All" active={category === 'all'} onPress={() => setCategory('all')} />
            {CATEGORIES.map((cat) => (
              <Chip key={cat.key} label={cat.label} icon={cat.icon} active={category === cat.key} onPress={() => setCategory(cat.key)} />
            ))}
          </ScrollView>
        </View>

        <View style={styles.toolbar}>
          <Txt variant="small" muted>
            {results.length} {results.length === 1 ? 'product' : 'products'}
          </Txt>
          <View style={{ flexDirection: 'row', gap: 16 }}>
            <Pressable onPress={() => { tap(); setInStockOnly(!inStockOnly); }} hitSlop={8} style={styles.toolBtn}>
              <Feather name={inStockOnly ? 'check-square' : 'square'} size={15} color={c.textSoft} />
              <Txt variant="small" weight="medium" color={c.textSoft}>
                In stock
              </Txt>
            </Pressable>
            <Pressable onPress={cycleSort} hitSlop={8} style={styles.toolBtn}>
              <Feather name="bar-chart-2" size={15} color={c.textSoft} style={{ transform: [{ rotate: '90deg' }] }} />
              <Txt variant="small" weight="medium" color={c.textSoft}>
                {SORTS.find((s) => s.key === sort)?.label}
              </Txt>
            </Pressable>
          </View>
        </View>

        <FlatList
          data={results}
          keyExtractor={(p) => p.id}
          numColumns={2}
          keyboardShouldPersistTaps="handled"
          columnWrapperStyle={{ gap: 14, paddingHorizontal: 20 }}
          contentContainerStyle={{ gap: 22, paddingBottom: 32, paddingTop: 4 }}
          renderItem={({ item }) => <ProductCard product={item} width={cardW} />}
          ListEmptyComponent={
            <EmptyState icon="search" title="Nothing found" message="Try another search term or clear the filters." action="Clear filters" onAction={() => { setQ(''); setCategory('all'); setInStockOnly(false); }} />
          }
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  search: { marginTop: 14, height: 48, borderRadius: RADIUS.md, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 12 },
  toolbar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 14 },
  toolBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
