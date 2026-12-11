import { useEffect, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Image } from '../../components/Img';
import { router, useLocalSearchParams } from '../../navigation/router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '../../components/Icon';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../context/StoreContext';
import { useToast } from '../../context/ToastContext';
import { addToCart, subscribeProduct, subscribeReviews, submitReview } from '../../lib/api';
import { categoryLabel } from '../../lib/catalog';
import { relative } from '../../lib/format';
import { Price, WishButton } from '../../components/ProductCard';
import { Button, Divider, EmptyState, IconButton, Input, Loader, Stars, Stepper, Txt } from '../../components/ui';
import { RADIUS } from '../../theme/palettes';

export default function ProductDetail() {
  const { id } = useLocalSearchParams();
  const { c } = useTheme();
  const { user, profile, role } = useAuth();
  const { cart, cartCount } = useStore();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { width: winW } = useWindowDimensions();
  const width = Math.min(winW, 760);
  const galleryH = Math.min(width, 560);

  const [product, setProduct] = useState(undefined);
  const [reviews, setReviews] = useState([]);
  const [imgIndex, setImgIndex] = useState(0);
  const [qty, setQty] = useState(1);
  const [adding, setAdding] = useState(false);

  useEffect(() => subscribeProduct(id, setProduct, () => setProduct(null)), [id]);
  useEffect(() => subscribeReviews(id, setReviews, () => {}), [id]);

  if (product === undefined) return <Loader />;
  if (product === null)
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
        <IconButton icon="arrow-left" onPress={() => router.back()} style={{ margin: 8 }} />
        <EmptyState icon="alert-circle" title="Product not found" message="It may have been removed from the store." />
      </View>
    );

  const isCustomer = role === 'customer';
  const isStaff = role === 'owner' || role === 'employee';
  const inCart = cart.find((l) => l.productId === product.id)?.qty || 0;
  const maxQty = Math.max(0, Math.min(product.stock - inCart, 10 - inCart));
  const soldOut = product.stock <= 0;
  const myReview = reviews.find((r) => r.id === user?.uid);

  async function add(buyNow) {
    if (buyNow && inCart > 0) return router.push('/checkout'); // already in cart – don't add another
    if (maxQty <= 0) {
      if (buyNow) return router.push('/checkout');
      return toast(soldOut ? 'Sold out' : 'You already have the maximum in your cart', 'info');
    }
    setAdding(true);
    try {
      await addToCart(user.uid, product, Math.min(qty, maxQty));
      setQty(1);
      if (buyNow) router.push('/checkout');
      else toast(`Added to cart`);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setAdding(false);
    }
  }

  const stockLine = soldOut
    ? { text: 'Out of stock', color: c.danger, icon: 'x-circle' }
    : product.stock <= 5
      ? { text: `Only ${product.stock} left in stock`, color: c.warning, icon: 'alert-triangle' }
      : { text: 'In stock · ships in 24 hours', color: c.success, icon: 'check-circle' };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 140, width, alignSelf: 'center' }} showsVerticalScrollIndicator={false}>
        {/* Gallery */}
        <View style={{ height: galleryH, backgroundColor: c.imageBg }}>
          <FlatList
            data={product.images}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            keyExtractor={(u, i) => u + i}
            onScroll={(e) => setImgIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
            scrollEventThrottle={32}
            renderItem={({ item }) => (
              <Image source={item} style={{ width, height: galleryH }} contentFit="cover" transition={250} />
            )}
          />
          <View style={[styles.galleryTop, { top: insets.top + 8 }]}>
            <IconButton icon="arrow-left" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} style={{ backgroundColor: c.card }} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {isCustomer && <WishButton productId={product.id} size={40} />}
              {isCustomer && (
                <IconButton icon="shopping-bag" badge={cartCount} onPress={() => router.push('/customer/cart')} style={{ backgroundColor: c.card }} />
              )}
            </View>
          </View>
          {product.images.length > 1 && (
            <View style={styles.dots}>
              {product.images.map((u, i) => (
                <View key={u + i} style={{ width: i === imgIndex ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: i === imgIndex ? '#fff' : 'rgba(255,255,255,0.55)' }} />
              ))}
            </View>
          )}
        </View>

        {/* Info */}
        <View style={{ paddingHorizontal: 20, paddingTop: 22 }}>
          <Txt variant="overline" muted>
            {product.brand} · {categoryLabel(product.category)}
          </Txt>
          <Txt variant="h1" style={{ marginTop: 6 }}>
            {product.name}
          </Txt>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
            <Stars value={product.rating} size={14} />
            <Txt variant="small" muted>
              {product.reviewCount ? `${Number(product.rating).toFixed(1)} · ${product.reviewCount} ratings` : 'No ratings yet'}
            </Txt>
          </View>
          <View style={{ marginTop: 18 }}>
            <Price price={product.price} mrp={product.mrp} size="lg" />
            <Txt variant="caption" muted style={{ marginTop: 4 }}>
              Inclusive of all taxes
            </Txt>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 }}>
            <Feather name={stockLine.icon} size={15} color={stockLine.color} />
            <Txt variant="small" weight="medium" color={stockLine.color}>
              {stockLine.text}
            </Txt>
          </View>

          <View style={[styles.perks, { backgroundColor: c.surface }]}>
            {[
              ['truck', 'Free delivery', 'over ₹999'],
              ['rotate-ccw', '7-day', 'returns'],
              ['shield', '1-year', 'warranty'],
            ].map(([icon, a, b]) => (
              <View key={icon} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
                <Feather name={icon} size={16} color={c.text} />
                <Txt variant="caption" center>
                  {a}
                  {'\n'}
                  <Txt variant="caption" muted>
                    {b}
                  </Txt>
                </Txt>
              </View>
            ))}
          </View>

          <Txt variant="h3" style={{ marginTop: 26, marginBottom: 8 }}>
            About this item
          </Txt>
          <Txt color={c.textSoft}>{product.description}</Txt>

          {product.specs && Object.keys(product.specs).length > 0 && (
            <>
              <Txt variant="h3" style={{ marginTop: 26, marginBottom: 8 }}>
                Specifications
              </Txt>
              <View style={{ borderRadius: RADIUS.md, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, overflow: 'hidden' }}>
                {Object.entries(product.specs).map(([k, v], i) => (
                  <View key={k} style={{ flexDirection: 'row', paddingVertical: 12, paddingHorizontal: 14, backgroundColor: i % 2 ? c.card : c.surface }}>
                    <Txt variant="small" muted style={{ width: 120 }}>
                      {k}
                    </Txt>
                    <Txt variant="small" weight="medium" style={{ flex: 1 }}>
                      {v}
                    </Txt>
                  </View>
                ))}
              </View>
            </>
          )}

          <Reviews
            reviews={reviews}
            product={product}
            canReview={isCustomer}
            myReview={myReview}
            onSubmit={async (rating, text) => {
              await submitReview(product.id, user, profile.name, rating, text);
              toast(myReview ? 'Review updated' : 'Thanks for your review!');
            }}
          />
        </View>
      </ScrollView>

      {/* Sticky action bar */}
      <View style={[styles.bar, { backgroundColor: c.bg, borderTopColor: c.border, paddingBottom: Math.max(insets.bottom, 14) }]}>
        <View style={{ width: '100%', maxWidth: 720, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {isCustomer && (
            <>
              {!soldOut && maxQty > 0 && <Stepper value={qty} max={maxQty} onChange={(q) => setQty(Math.max(1, q))} />}
              <Button title={soldOut ? 'Sold out' : 'Add to cart'} variant="outline" disabled={soldOut} loading={adding} onPress={() => add(false)} style={{ flex: 1 }} size="md" />
              <Button title="Buy now" disabled={soldOut} onPress={() => add(true)} style={{ flex: 1 }} size="md" />
            </>
          )}
          {isStaff && (
            <>
              <View style={{ flex: 1 }}>
                <Txt variant="caption" muted>
                  Stock · Sold
                </Txt>
                <Txt weight="semibold">
                  {product.stock} · {product.sold || 0}
                </Txt>
              </View>
              <Button title="Edit product" icon="edit-2" full={false} size="md" onPress={() => router.push({ pathname: '/product-form', params: { id: product.id } })} />
            </>
          )}
        </View>
      </View>
    </View>
  );
}

function Reviews({ reviews, product, canReview, myReview, onSubmit }: any) {
  const { c } = useTheme();
  const [writing, setWriting] = useState(false);
  const [rating, setRating] = useState(myReview?.rating || 0);
  const [text, setText] = useState(myReview?.text || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);


  return (
    <View style={{ marginTop: 30 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <Txt variant="h3">Reviews</Txt>
        {canReview && !writing && (
          <Button title={myReview ? 'Edit your review' : 'Write a review'} variant="secondary" size="sm" full={false} icon="edit-3" onPress={() => { setRating(myReview?.rating || 0); setText(myReview?.text || ''); setErr(null); setWriting(true); }} />
        )}
      </View>

      {writing && (
        <View style={{ padding: 16, borderRadius: RADIUS.lg, backgroundColor: c.surface, marginBottom: 16 }}>
          <Txt variant="small" weight="medium" style={{ marginBottom: 10 }}>
            Your rating
          </Txt>
          <Stars value={rating} size={28} gap={8} onChange={setRating} />
          <Input multiline placeholder="What did you like or dislike?" value={text} onChangeText={setText} style={{ marginTop: 14 }} error={err} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title="Cancel" variant="ghost" size="md" style={{ flex: 1 }} onPress={() => setWriting(false)} />
            <Button
              title="Submit"
              size="md"
              loading={busy}
              style={{ flex: 1 }}
              onPress={async () => {
                if (!rating) return setErr('Pick a star rating');
                if (text.trim().length < 4) return setErr('Write a few words');
                setErr(null);
                setBusy(true);
                try {
                  await onSubmit(rating, text);
                  setWriting(false);
                } catch (e) {
                  setErr(e.message);
                } finally {
                  setBusy(false);
                }
              }}
            />
          </View>
        </View>
      )}

      {reviews.length === 0 ? (
        <Txt muted variant="small">
          {product.reviewCount ? `Rated ${Number(product.rating).toFixed(1)} by ${product.reviewCount} shoppers. No written reviews yet.` : 'No reviews yet. Be the first to share your thoughts.'}
        </Txt>
      ) : (
        reviews.map((r, i) => (
          <View key={r.id}>
            {i > 0 && <Divider style={{ marginVertical: 14 }} />}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Txt weight="semibold" variant="small">
                {r.userName}
              </Txt>
              <Txt variant="caption" muted>
                {relative(r.createdAt)}
              </Txt>
            </View>
            <View style={{ marginTop: 4 }}>
              <Stars value={r.rating} size={12} />
            </View>
            <Txt variant="small" color={c.textSoft} style={{ marginTop: 6 }}>
              {r.text}
            </Txt>
          </View>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  galleryTop: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between' },
  dots: { position: 'absolute', bottom: 16, alignSelf: 'center', flexDirection: 'row', gap: 6 },
  perks: { flexDirection: 'row', marginTop: 22, paddingVertical: 14, borderRadius: RADIUS.lg },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
});
