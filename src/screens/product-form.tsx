import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Switch, View } from 'react-native';
import { Image } from '../components/Img';
import { Redirect, router, useLocalSearchParams } from '../navigation/router';
import { Feather } from '../components/Icon';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import { deleteProduct, saveProduct } from '../lib/api';
import { CATEGORIES } from '../lib/catalog';
import { discountPct } from '../lib/format';
import { confirm } from '../components/AccountScreen';
import { Button, Chip, IconButton, Input, Loader, Screen, TopBar, Txt } from '../components/ui';
import { RADIUS } from '../theme/palettes';

export default function ProductFormScreen() {
  const { id } = useLocalSearchParams();
  const { role, initializing } = useAuth();
  const { byId, productsLoading } = useStore();
  if (initializing || productsLoading) return <Loader />;
  if (role !== 'owner' && role !== 'employee') return <Redirect href="/" />;
  if (id && !byId[id]) return <Redirect href="/staff/inventory" />;
  return <ProductForm id={id} existing={id ? byId[id] : null} role={role} />;
}

function ProductForm({ id, existing, role }: any) {
  const { c } = useTheme();
  const toast = useToast();

  const [form, setForm] = useState(() => ({
    name: existing?.name || '',
    brand: existing?.brand || '',
    category: existing?.category || 'phones',
    price: existing ? String(existing.price) : '',
    mrp: existing ? String(existing.mrp || '') : '',
    stock: existing ? String(existing.stock) : '10',
    costPrice: existing?.costPrice != null ? String(existing.costPrice) : '',
    lowStockThreshold: existing?.lowStockThreshold != null ? String(existing.lowStockThreshold) : '',
    description: existing?.description || '',
    featured: !!existing?.featured,
    images: existing?.images?.length ? [...existing.images] : [''],
    specs: existing?.specs ? Object.entries(existing.specs as Record<string, string>).map(([k, v]) => ({ k, v })) : [{ k: '', v: '' }],
  }));
  const [errors, setErrors] = useState<any>({});
  const [busy, setBusy] = useState(false);

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const setImage = (i, v) => setForm((f) => ({ ...f, images: f.images.map((u, j) => (j === i ? v : u)) }));
  const setSpec = (i, key, v) => setForm((f) => ({ ...f, specs: f.specs.map((s, j) => (j === i ? { ...s, [key]: v } : s)) }));

  async function save() {
    const e: any = {};
    if (form.name.trim().length < 2) e.name = 'Required';
    if (!form.brand.trim()) e.brand = 'Required';
    const price = Number(form.price);
    const mrp = Number(form.mrp || form.price);
    if (!price || price <= 0) e.price = 'Enter a price';
    if (mrp < price) e.mrp = 'MRP must be ≥ price';
    if (!/^\d+$/.test(form.stock.trim())) e.stock = 'Whole number';
    if (form.costPrice.trim() && !(Number(form.costPrice) > 0)) e.costPrice = 'Enter a positive amount';
    if (form.lowStockThreshold.trim() && !/^\d+$/.test(form.lowStockThreshold.trim())) e.lowStockThreshold = 'Whole number';
    const imgs = form.images.map((u) => u.trim()).filter(Boolean);
    if (!imgs.length) e.images = 'Add at least one image URL';
    else if (imgs.some((u) => !/^https?:\/\//.test(u))) e.images = 'Image links must start with http(s)://';
    if (form.description.trim().length < 10) e.description = 'Write a short description';
    setErrors(e);
    if (Object.keys(e).length) return toast('Please fix the highlighted fields', 'error');

    setBusy(true);
    try {
      const specs = Object.fromEntries(form.specs.filter((s) => s.k.trim() && s.v.trim()).map((s) => [s.k.trim(), s.v.trim()]));
      const newId = await saveProduct(
        { ...form, price, mrp, images: imgs, specs, costPrice: form.costPrice.trim(), lowStockThreshold: form.lowStockThreshold.trim() },
        id
      );
      toast(id ? 'Product updated' : 'Product added');
      if (id) router.back();
      else router.replace(`/product/${newId}`);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  function remove() {
    confirm('Delete product?', `${existing.name} will be removed from the store. Past orders keep their copy.`, async () => {
      try {
        await deleteProduct(id);
        toast('Product deleted', 'info');
        router.replace('/staff/inventory');
      } catch (err) {
        toast(err.message, 'error');
      }
    }, 'Delete');
  }

  const off = discountPct(Number(form.price), Number(form.mrp));

  return (
    <Screen>
      <TopBar title={id ? 'Edit product' : 'New product'} right={id && role === 'owner' ? <IconButton icon="trash-2" color={c.danger} onPress={remove} /> : null} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingBottom: 48, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
          <Section title="Basics" />
          <Input label="Product name" value={form.name} onChangeText={set('name')} error={errors.name} placeholder="e.g. Galaxy S24" />
          <Input label="Brand" value={form.brand} onChangeText={set('brand')} error={errors.brand} placeholder="e.g. Samsung" />
          <Txt variant="caption" color={c.textSoft} style={{ marginBottom: 8 }}>
            Category
          </Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 }}>
            {CATEGORIES.map((cat) => (
              <Chip key={cat.key} label={cat.label} icon={cat.icon} active={form.category === cat.key} onPress={() => set('category')(cat.key)} />
            ))}
          </View>

          <Section title="Pricing & stock" />
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Input label="Selling price (₹)" keyboardType="number-pad" value={form.price} onChangeText={set('price')} error={errors.price} style={{ flex: 1 }} />
            <Input label="MRP (₹)" keyboardType="number-pad" value={form.mrp} onChangeText={set('mrp')} error={errors.mrp} hint={off ? `${off}% off` : ' '} style={{ flex: 1 }} />
          </View>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Input label="Units in stock" keyboardType="number-pad" value={form.stock} onChangeText={set('stock')} error={errors.stock} style={{ flex: 1 }} />
            <Input
              label="Reorder at (units)"
              keyboardType="number-pad"
              value={form.lowStockThreshold}
              onChangeText={set('lowStockThreshold')}
              error={errors.lowStockThreshold}
              placeholder="5"
              hint="Low-stock alert level"
              style={{ flex: 1 }}
            />
          </View>
          <Input
            label="Cost price (₹, optional)"
            keyboardType="number-pad"
            value={form.costPrice}
            onChangeText={set('costPrice')}
            error={errors.costPrice}
            placeholder="What the store pays"
            hint={Number(form.costPrice) > 0 && Number(form.price) > 0 ? `Margin ${Math.round((1 - Number(form.costPrice) / Number(form.price)) * 100)}% · staff only` : 'Staff only, never shown to customers'}
          />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
            <View style={{ flex: 1 }}>
              <Txt weight="medium">Featured on home</Txt>
              <Txt variant="caption" muted>
                Shows in the Featured row for customers
              </Txt>
            </View>
            <Switch value={form.featured} onValueChange={set('featured')} trackColor={{ true: c.text, false: c.border }} thumbColor={c.card} ios_backgroundColor={c.border} />
          </View>

          <Section title="Images" />
          <Txt variant="caption" muted style={{ marginTop: -6, marginBottom: 12 }}>
            Paste image links (e.g. from Unsplash or the brand website). First image is the cover.
          </Txt>
          {form.images.map((u, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
              <View style={{ width: 52, height: 52, borderRadius: 12, overflow: 'hidden', backgroundColor: c.imageBg, alignItems: 'center', justifyContent: 'center' }}>
                {/^https?:\/\//.test(u.trim()) ? (
                  <Image source={u.trim()} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                ) : (
                  <Feather name="image" size={18} color={c.muted} />
                )}
              </View>
              <Input value={u} onChangeText={(v) => setImage(i, v)} placeholder="https://…" autoCapitalize="none" style={{ flex: 1 }} />
              {form.images.length > 1 && <IconButton icon="x" size={36} onPress={() => setForm((f) => ({ ...f, images: f.images.filter((_, j) => j !== i) }))} style={{ marginTop: 8 }} />}
            </View>
          ))}
          {!!errors.images && (
            <Txt variant="caption" color={c.danger} style={{ marginTop: -6, marginBottom: 10 }}>
              {errors.images}
            </Txt>
          )}
          {form.images.length < 5 && (
            <AddRow label="Add another image" onPress={() => setForm((f) => ({ ...f, images: [...f.images, ''] }))} />
          )}

          <Section title="Details" />
          <Input label="Description" multiline value={form.description} onChangeText={set('description')} error={errors.description} placeholder="What makes this product great?" />
          <Txt variant="caption" color={c.textSoft} style={{ marginBottom: 8 }}>
            Specifications
          </Txt>
          {form.specs.map((s, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
              <Input value={s.k} onChangeText={(v) => setSpec(i, 'k', v)} placeholder="Display" style={{ flex: 0.8 }} />
              <Input value={s.v} onChangeText={(v) => setSpec(i, 'v', v)} placeholder='6.1" OLED' style={{ flex: 1.2 }} />
              <IconButton icon="minus-circle" size={36} color={c.muted} onPress={() => setForm((f) => ({ ...f, specs: f.specs.filter((_, j) => j !== i) }))} style={{ marginTop: 8 }} />
            </View>
          ))}
          <AddRow label="Add specification" onPress={() => setForm((f) => ({ ...f, specs: [...f.specs, { k: '', v: '' }] }))} />

          <Button title={id ? 'Save changes' : 'Add product'} onPress={save} loading={busy} style={{ marginTop: 28 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

function Section({ title }: any) {
  return (
    <Txt variant="overline" muted style={{ marginTop: 10, marginBottom: 14 }}>
      {title}
    </Txt>
  );
}

function AddRow({ label, onPress }: any) {
  const { c } = useTheme();
  return (
    <Pressable onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, marginBottom: 14, borderRadius: RADIUS.md }}>
      <Feather name="plus" size={16} color={c.text} />
      <Txt variant="small" weight="semibold">
        {label}
      </Txt>
    </Pressable>
  );
}
