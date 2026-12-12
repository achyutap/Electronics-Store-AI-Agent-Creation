import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  updateProfile as updateAuthProfile,
} from '@react-native-firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getCountFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  addDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  writeBatch,
  runTransaction,
  serverTimestamp,
  Timestamp,
  increment,
  deleteField,
} from '@react-native-firebase/firestore';
import { auth, db, createUserOnSecondaryApp } from './firebase';
import { DEMO_PRODUCTS } from './catalog';

/*
 Firestore layout
 ────────────────
 config/store                    { storeName, ownerUid, createdAt, aiForEmployees? }
 users/{uid}                     { name, email, phone, role: customer|employee|owner, active,
                                   position?, address{...}, createdAt, createdBy? }
 users/{uid}/cart/{productId}    { productId, name, brand, image, price, qty, addedAt }
 users/{uid}/wishlist/{pid}      { productId, addedAt }
 products/{id}                   { name, brand, category, price, mrp, stock, sold, images[],
                                   description, specs{}, rating, reviewCount, featured, createdAt, updatedAt,
                                   costPrice?, lowStockThreshold? (staff-only, optional) }
 products/{id}/reviews/{uid}     { rating, text, userName, createdAt }
 orders/{id}                     { orderNo, userId, customer{name,email,phone},
                                   items[{productId,name,brand,category?,image,price,qty}], subtotal,
                                   shipping, tax, total, address{}, payment{method,status}, status,
                                   history[{status, at, by}], createdAt, updatedAt }
 assistantChats/{chatId}         { uid, title, sessionId, createdAt, updatedAt, lastPrompt, lastAnswer, runCount }
 assistantChats/{id}/turns/{runId} { prompt, answer, status, files[], steps[], createdAt }
*/

export const ORDER_FLOW = ['placed', 'confirmed', 'packed', 'shipped', 'delivered'];
export const STATUS_LABEL = {
  placed: 'Placed',
  confirmed: 'Confirmed',
  packed: 'Packed',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};
export const nextStatus = (s) => {
  const i = ORDER_FLOW.indexOf(s);
  return i >= 0 && i < ORDER_FLOW.length - 1 ? ORDER_FLOW[i + 1] : null;
};

const snapList = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

// ───────────────────────── Auth & accounts ─────────────────────────

export async function registerCustomer({ name, email, phone, password }) {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await updateAuthProfile(cred.user, { displayName: name });
  await setDoc(doc(db, 'users', cred.user.uid), {
    name: name.trim(),
    email: email.trim().toLowerCase(),
    phone: phone?.trim() || '',
    role: 'customer',
    active: true,
    address: null,
    createdAt: serverTimestamp(),
  });
  return cred.user;
}

export const login = (email, password) => signInWithEmailAndPassword(auth, email.trim(), password);
export const logout = () => signOut(auth);
export const resetPassword = (email) => sendPasswordResetEmail(auth, email.trim());

/** Live store config (includes aiForEmployees: may employees use the Assistant?). */
export const subscribeStoreConfig = (cb, onErr?) =>
  onSnapshot(doc(db, 'config', 'store'), (d) => cb(d.exists() ? d.data() : null), onErr);

/** Owner only (enforced by the rules): let employees use the Assistant tab. */
export const setAiForEmployees = (on: boolean) => updateDoc(doc(db, 'config', 'store'), { aiForEmployees: on });

export async function getStoreConfig() {
  const snap = await getDoc(doc(db, 'config', 'store'));
  return snap.exists() ? snap.data() : null;
}

/** First-run only: creates the owner account and claims the store. */
export async function setupOwner({ storeName, name, email, phone, password }) {
  if (await getStoreConfig()) throw new Error('This store already has an owner. Please sign in.');
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await updateAuthProfile(cred.user, { displayName: name });
  const batch = writeBatch(db);
  batch.set(doc(db, 'config', 'store'), {
    storeName: storeName.trim() || 'Volt',
    ownerUid: cred.user.uid,
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'users', cred.user.uid), {
    name: name.trim(),
    email: email.trim().toLowerCase(),
    phone: phone?.trim() || '',
    role: 'owner',
    position: 'Owner',
    active: true,
    address: null,
    createdAt: serverTimestamp(),
  });
  await batch.commit();
  return cred.user;
}

/** Owner-only: creates a staff login without signing the owner out. */
export async function createEmployee(owner, { name, email, phone, position, password }) {
  const uid = await createUserOnSecondaryApp(email.trim(), password, name);
  await setDoc(doc(db, 'users', uid), {
    name: name.trim(),
    email: email.trim().toLowerCase(),
    phone: phone?.trim() || '',
    position: position?.trim() || 'Store associate',
    role: 'employee',
    active: true,
    address: null,
    createdBy: owner.uid,
    createdAt: serverTimestamp(),
  });
  return uid;
}

export const setEmployeeActive = (uid, active) =>
  updateDoc(doc(db, 'users', uid), { active, updatedAt: serverTimestamp() });

export const updateEmployee = (uid, data) =>
  updateDoc(doc(db, 'users', uid), { ...data, updatedAt: serverTimestamp() });

export const subscribeEmployees = (cb, onErr) =>
  onSnapshot(
    query(collection(db, 'users'), where('role', '==', 'employee')),
    (s) => cb(snapList(s).sort((a, b) => (a.name || '').localeCompare(b.name || ''))),
    onErr
  );

export async function countCustomers() {
  // Server-side count: 1 read per 1000 customers instead of reading every customer document.
  const s = await getCountFromServer(query(collection(db, 'users'), where('role', '==', 'customer')));
  return s.data().count;
}

export const updateMyProfile = (uid, data) =>
  updateDoc(doc(db, 'users', uid), { ...data, updatedAt: serverTimestamp() });

// ───────────────────────── Products ─────────────────────────

export const subscribeProducts = (cb, onErr) =>
  onSnapshot(collection(db, 'products'), (s) => cb(snapList(s)), onErr);

export const subscribeProduct = (id, cb, onErr) =>
  onSnapshot(doc(db, 'products', id), (d) => cb(d.exists() ? { id: d.id, ...d.data() } : null), onErr);

export async function saveProduct(data, id) {
  const clean: any = {
    name: data.name.trim(),
    brand: data.brand.trim(),
    category: data.category,
    price: Number(data.price),
    mrp: Number(data.mrp) || Number(data.price),
    stock: Math.max(0, parseInt(data.stock, 10) || 0),
    images: data.images.filter(Boolean),
    description: data.description.trim(),
    specs: data.specs || {},
    featured: !!data.featured,
    updatedAt: serverTimestamp(),
  };
  // Optional staff-only fields (never shown to customers). Empty = not set.
  const optional = { costPrice: data.costPrice, lowStockThreshold: data.lowStockThreshold };
  Object.entries(optional).forEach(([k, v]) => {
    const n = v === '' || v === undefined || v === null ? null : Number(v);
    if (n !== null && Number.isFinite(n)) clean[k] = n;
    else if (id) clean[k] = deleteField(); // cleared on edit
  });
  if (id) {
    await updateDoc(doc(db, 'products', id), clean);
    return id;
  }
  const ref = await addDoc(collection(db, 'products'), {
    ...clean,
    sold: 0,
    rating: 0,
    reviewCount: 0,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export const adjustStock = (id, delta) =>
  updateDoc(doc(db, 'products', id), { stock: increment(delta), updatedAt: serverTimestamp() });

export const deleteProduct = (id) => deleteDoc(doc(db, 'products', id));

/** Writes the demo catalogue. Skips products whose name already exists. */
export async function seedCatalog() {
  const existing = await getDocs(collection(db, 'products'));
  const names = new Set(existing.docs.map((d) => d.data().name));
  const batch = writeBatch(db);
  let added = 0;
  const now = Date.now();
  DEMO_PRODUCTS.forEach((p, i) => {
    if (names.has(p.name)) return;
    batch.set(doc(collection(db, 'products')), {
      ...p,
      createdAt: Timestamp.fromMillis(now - i * 3600_000),
      updatedAt: serverTimestamp(),
    });
    added++;
  });
  if (added) await batch.commit();
  return added;
}

// ───────────────────────── Cart & wishlist ─────────────────────────

export const subscribeCart = (uid, cb, onErr) =>
  onSnapshot(
    collection(db, 'users', uid, 'cart'),
    (s) =>
      cb(snapList(s).sort((a, b) => (a.addedAt?.seconds || 0) - (b.addedAt?.seconds || 0))),
    onErr
  );

export async function addToCart(uid, product, qty = 1) {
  const ref = doc(db, 'users', uid, 'cart', product.id);
  const existing = await getDoc(ref);
  const current = existing.exists() ? existing.data().qty : 0;
  const nextQty = Math.min(current + qty, product.stock, 10);
  if (nextQty <= current) return current; // already at limit
  await setDoc(ref, {
    productId: product.id,
    name: product.name,
    brand: product.brand,
    image: product.images?.[0] || null,
    price: product.price,
    qty: nextQty,
    addedAt: existing.exists() ? existing.data().addedAt : serverTimestamp(),
  });
  return nextQty;
}

export const setCartQty = (uid, productId, qty) =>
  qty <= 0
    ? deleteDoc(doc(db, 'users', uid, 'cart', productId))
    : updateDoc(doc(db, 'users', uid, 'cart', productId), { qty });

export const removeFromCart = (uid, productId) => deleteDoc(doc(db, 'users', uid, 'cart', productId));

export async function clearCart(uid) {
  const s = await getDocs(collection(db, 'users', uid, 'cart'));
  const batch = writeBatch(db);
  s.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
}

export const subscribeWishlist = (uid, cb, onErr) =>
  onSnapshot(collection(db, 'users', uid, 'wishlist'), (s) => cb(s.docs.map((d) => d.id)), onErr);

export async function toggleWishlist(uid, productId, on) {
  const ref = doc(db, 'users', uid, 'wishlist', productId);
  if (on) await setDoc(ref, { productId, addedAt: serverTimestamp() });
  else await deleteDoc(ref);
}

// ───────────────────────── Orders ─────────────────────────

export const SHIPPING_FREE_ABOVE = 999;
export const SHIPPING_FEE = 79;
export const TAX_RATE = 0.18; // GST shown as included in price for display

export function priceBreakdown(items) {
  const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
  const shipping = subtotal === 0 || subtotal >= SHIPPING_FREE_ABOVE ? 0 : SHIPPING_FEE;
  const tax = Math.round(subtotal - subtotal / (1 + TAX_RATE)); // GST included in price
  return { subtotal, shipping, tax, total: subtotal + shipping };
}

const makeOrderNo = () =>
  'VLT-' + Date.now().toString(36).toUpperCase().slice(-6) + Math.floor(Math.random() * 90 + 10);

/**
 * Places an order atomically: re-reads live prices & stock, fails if anything is
 * out of stock, decrements stock, then writes the order. Cart is cleared after.
 */
export async function placeOrder({ user, profile, cartItems, address, paymentMethod }) {
  const orderRef = doc(collection(db, 'orders'));
  const orderNo = makeOrderNo();

  await runTransaction(db, async (tx) => {
    const refs = cartItems.map((i) => doc(db, 'products', i.productId));
    const snaps = await Promise.all(refs.map((r) => tx.get(r)));

    const items = snaps.map((snap, idx) => {
      const ci = cartItems[idx];
      if (!snap.exists()) throw new Error(`${ci.name} is no longer available.`);
      const p = snap.data();
      if (p.stock < ci.qty)
        throw new Error(
          p.stock === 0 ? `${p.name} just sold out.` : `Only ${p.stock} left of ${p.name}.`
        );
      return {
        productId: snap.id,
        name: p.name,
        brand: p.brand,
        category: p.category, // copied so analysis (e.g. revenue by category) needs no join
        image: p.images?.[0] || null,
        price: p.price,
        qty: ci.qty,
      };
    });

    snaps.forEach((snap, idx) => {
      tx.update(refs[idx], {
        stock: snap.data().stock - items[idx].qty,
        sold: (snap.data().sold || 0) + items[idx].qty,
      });
    });

    const totals = priceBreakdown(items);
    const now = Timestamp.now();
    tx.set(orderRef, {
      orderNo,
      userId: user.uid,
      customer: { name: profile.name, email: profile.email, phone: profile.phone || '' },
      items,
      itemCount: items.reduce((s, i) => s + i.qty, 0),
      ...totals,
      address,
      payment: {
        method: paymentMethod,
        status: paymentMethod === 'cod' ? 'pending' : 'paid',
      },
      status: 'placed',
      history: [{ status: 'placed', at: now, by: profile.name }],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  await clearCart(user.uid);
  return { id: orderRef.id, orderNo };
}

export const subscribeMyOrders = (uid, cb, onErr) =>
  onSnapshot(
    query(collection(db, 'orders'), where('userId', '==', uid)),
    (s) =>
      cb(snapList(s).sort((a, b) => (b.createdAt?.seconds || 9e12) - (a.createdAt?.seconds || 9e12))),
    onErr
  );

export const subscribeAllOrders = (cb, onErr, max = 300) =>
  onSnapshot(
    query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(max)),
    (s) => cb(snapList(s)),
    onErr
  );

export const subscribeOrder = (id, cb, onErr) =>
  onSnapshot(doc(db, 'orders', id), (d) => cb(d.exists() ? { id: d.id, ...d.data() } : null), onErr);

export async function advanceOrder(order, byName) {
  const to = nextStatus(order.status);
  if (!to) return;
  const patch: any = {
    status: to,
    history: [...(order.history || []), { status: to, at: Timestamp.now(), by: byName }],
    updatedAt: serverTimestamp(),
  };
  if (to === 'delivered' && order.payment?.method === 'cod')
    patch.payment = { ...order.payment, status: 'paid' };
  await updateDoc(doc(db, 'orders', order.id), patch);
}

/** Cancels an order and puts the stock back on the shelf. */
export async function cancelOrder(order, byName, reason = '') {
  await runTransaction(db, async (tx) => {
    const ref = doc(db, 'orders', order.id);
    const snap = await tx.get(ref);
    const live = snap.data();
    if (['shipped', 'delivered', 'cancelled'].includes(live.status))
      throw new Error(`Order is already ${live.status} and can't be cancelled.`);

    const prodRefs = live.items.map((i) => doc(db, 'products', i.productId));
    const prodSnaps = await Promise.all(prodRefs.map((r) => tx.get(r)));

    prodSnaps.forEach((ps, idx) => {
      if (!ps.exists()) return;
      const p = ps.data();
      tx.update(prodRefs[idx], {
        stock: p.stock + live.items[idx].qty,
        sold: Math.max(0, (p.sold || 0) - live.items[idx].qty),
      });
    });

    tx.update(ref, {
      status: 'cancelled',
      cancelReason: reason,
      history: [...(live.history || []), { status: 'cancelled', at: Timestamp.now(), by: byName }],
      updatedAt: serverTimestamp(),
    });
  });
}

// ───────────────────────── Reviews ─────────────────────────

export const subscribeReviews = (productId, cb, onErr) =>
  onSnapshot(
    collection(db, 'products', productId, 'reviews'),
    (s) => cb(snapList(s).sort((a, b) => (b.createdAt?.seconds || 9e12) - (a.createdAt?.seconds || 9e12))),
    onErr
  );

export async function submitReview(productId, user, userName, rating, text) {
  const pRef = doc(db, 'products', productId);
  const rRef = doc(db, 'products', productId, 'reviews', user.uid);
  await runTransaction(db, async (tx) => {
    const [pSnap, rSnap] = await Promise.all([tx.get(pRef), tx.get(rRef)]);
    const p = pSnap.data();
    const count = p.reviewCount || 0;
    const avg = p.rating || 0;
    let newCount;
    let newAvg;
    if (rSnap.exists()) {
      newCount = count;
      newAvg = count ? (avg * count - rSnap.data().rating + rating) / count : rating;
    } else {
      newCount = count + 1;
      newAvg = (avg * count + rating) / newCount;
    }
    tx.update(pRef, { rating: Math.round(newAvg * 10) / 10, reviewCount: newCount });
    tx.set(rRef, { rating, text: text.trim(), userName, createdAt: serverTimestamp() });
  });
}
