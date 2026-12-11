import { useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Image } from '../../components/Img';
import { router } from '../../navigation/router';
import { Feather } from '../../components/Icon';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../context/StoreContext';
import { BANNERS, CATEGORIES } from '../../lib/catalog';
import { discountPct } from '../../lib/format';
import ProductCard from '../../components/ProductCard';
import { EmptyState, IconButton, Loader, Screen, SectionHeader, Txt, tap } from '../../components/ui';
import { RADIUS } from '../../theme/palettes';

const MAX_W = 760;

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default function Home() {
  const { c, isDark, toggleDark } = useTheme();
  const { profile } = useAuth();
  const { products, productsLoading, wishlist } = useStore();
  const { width: winW } = useWindowDimensions();
  const width = Math.min(winW, MAX_W);
  const cardW = (width - 20 * 2 - 14) / 2;

  const { featured, deals, newest } = useMemo(() => {
    const inStock = products.filter((p) => p.stock > 0);
    return {
      featured: products.filter((p) => p.featured).slice(0, 10),
      deals: [...inStock].sort((a, b) => discountPct(b.price, b.mrp) - discountPct(a.price, a.mrp)).slice(0, 4),
      newest: [...products].sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)).slice(0, 10),
    };
  }, [products]);

  if (productsLoading) return <Loader />;

  const openCategory = (key) => router.push({ pathname: '/customer/shop', params: { category: key } });

  return (
    <Screen>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32, width, alignSelf: 'center' }}>
        {/* Header */}
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Txt variant="small" muted>
              {greeting()},
            </Txt>
            <Txt variant="h1" numberOfLines={1}>
              {profile?.name?.split(' ')[0] || 'there'}
            </Txt>
          </View>
          <IconButton icon={isDark ? 'sun' : 'moon'} filled onPress={toggleDark} />
          <IconButton icon="heart" filled badge={wishlist.length} onPress={() => router.push('/wishlist')} style={{ marginLeft: 8 }} />
        </View>

        {/* Search entry */}
        <Pressable
          onPress={() => router.push({ pathname: '/customer/shop', params: { focus: '1' } })}
          style={[styles.search, { backgroundColor: c.surface }]}
        >
          <Feather name="search" size={18} color={c.muted} />
          <Txt muted style={{ flex: 1 }}>
            Search phones, laptops, audio…
          </Txt>
          <Feather name="sliders" size={16} color={c.muted} />
        </Pressable>

        {products.length === 0 ? (
          <EmptyState
            icon="shopping-bag"
            title="The shelves are empty"
            message="No products have been added yet. Ask the store owner to add products or load the demo catalogue."
          />
        ) : (
          <>
            <Banners width={width} onOpen={openCategory} />

            {/* Categories */}
            <SectionHeader title="Categories" style={{ marginTop: 28 }} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 10 }}>
              {CATEGORIES.map((cat) => (
                <Pressable
                  key={cat.key}
                  onPress={() => {
                    tap();
                    openCategory(cat.key);
                  }}
                  style={({ pressed }) => [styles.cat, { borderColor: c.border, backgroundColor: c.card, opacity: pressed ? 0.7 : 1 }]}
                >
                  <Feather name={cat.icon} size={20} color={c.text} />
                  <Txt variant="caption" color={c.textSoft} numberOfLines={1}>
                    {cat.label}
                  </Txt>
                </Pressable>
              ))}
            </ScrollView>

            {featured.length > 0 && (
              <>
                <SectionHeader title="Featured" action="See all" onAction={() => router.push('/customer/shop')} style={{ marginTop: 30 }} />
                <FlatList
                  horizontal
                  data={featured}
                  keyExtractor={(p) => p.id}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ paddingHorizontal: 20, gap: 14 }}
                  renderItem={({ item }) => <ProductCard product={item} width={Math.min(cardW, 190)} />}
                />
              </>
            )}

            {deals.length > 0 && (
              <>
                <SectionHeader title="Best deals right now" style={{ marginTop: 30 }} />
                <View style={styles.grid}>
                  {deals.map((p) => (
                    <ProductCard key={p.id} product={p} width={cardW} />
                  ))}
                </View>
              </>
            )}

            <SectionHeader title="New arrivals" action="See all" onAction={() => router.push({ pathname: '/customer/shop', params: { sort: 'new' } })} style={{ marginTop: 30 }} />
            <FlatList
              horizontal
              data={newest}
              keyExtractor={(p) => p.id}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 20, gap: 14 }}
              renderItem={({ item }) => <ProductCard product={item} width={Math.min(cardW, 190)} />}
            />

            {/* Service strip */}
            <View style={[styles.perks, { borderColor: c.border }]}>
              {[
                ['truck', 'Free delivery', 'Orders over ₹999'],
                ['rotate-ccw', '7-day returns', 'No questions asked'],
                ['shield', '1-year warranty', 'On every product'],
              ].map(([icon, t, s]) => (
                <View key={t} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
                  <Feather name={icon} size={18} color={c.text} />
                  <Txt variant="caption" weight="semibold" center>
                    {t}
                  </Txt>
                  <Txt variant="caption" muted center style={{ fontSize: 11 }}>
                    {s}
                  </Txt>
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

function Banners({ width, onOpen }: any) {
  const { c } = useTheme();
  const [index, setIndex] = useState(0);
  const itemW = width - 40;
  const ref = useRef(null);
  return (
    <View style={{ marginTop: 20 }}>
      <FlatList
        ref={ref}
        horizontal
        data={BANNERS}
        keyExtractor={(b) => b.id}
        showsHorizontalScrollIndicator={false}
        snapToInterval={itemW + 12}
        decelerationRate="fast"
        contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}
        onScroll={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / (itemW + 12)))}
        scrollEventThrottle={32}
        renderItem={({ item }) => (
          <Pressable onPress={() => onOpen(item.category)} style={[styles.banner, { width: itemW, backgroundColor: c.imageBg }]}>
            <Image source={item.image} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.38)' }]} />
            <View style={{ position: 'absolute', left: 20, right: 20, bottom: 20 }}>
              <Txt variant="overline" color="rgba(255,255,255,0.8)">
                {item.kicker}
              </Txt>
              <Txt variant="h1" color="#fff" style={{ marginTop: 6 }}>
                {item.title}
              </Txt>
              <View style={styles.bannerCta}>
                <Txt variant="small" weight="semibold" color="#0A0A0A">
                  {item.cta}
                </Txt>
                <Feather name="arrow-right" size={14} color="#0A0A0A" />
              </View>
            </View>
          </Pressable>
        )}
      />
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 12 }}>
        {BANNERS.map((b, i) => (
          <View key={b.id} style={{ height: 6, width: i === index ? 18 : 6, borderRadius: 3, backgroundColor: i === index ? c.text : c.border }} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 10 },
  search: {
    marginHorizontal: 20,
    marginTop: 18,
    height: 50,
    borderRadius: RADIUS.md,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 12,
  },
  banner: { height: 220, borderRadius: RADIUS.xl, overflow: 'hidden' },
  bannerCta: {
    marginTop: 14,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#fff',
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 17,
  },
  cat: { width: 84, height: 84, borderRadius: RADIUS.lg, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center', gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 20, gap: 14, rowGap: 22 },
  perks: { flexDirection: 'row', marginHorizontal: 20, marginTop: 34, paddingVertical: 18, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
});
