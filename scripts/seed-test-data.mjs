#!/usr/bin/env node
/**
 * DEV ONLY: fills Firestore with realistic test data for the Assistant (analysis questions).
 *
 *   node scripts/seed-test-data.mjs            # create / refresh the test data
 *   node scripts/seed-test-data.mjs --dry-run  # only print what would be written
 *   node scripts/seed-test-data.mjs --clear    # remove everything this script created
 *
 * Credentials: a service-account key whose path is in SEED_SERVICE_ACCOUNT (falls back to
 * VOLT_AGENT_SA). The key file is never committed. With FIRESTORE_EMULATOR_HOST set, the local
 * emulator is used instead and no key is needed.
 *
 * Rules of the data:
 * - Every document this script creates has `seed: true`; ids start with `seed-`, so re-running
 *   overwrites instead of duplicating, and --clear removes exactly these documents.
 * - Products that already existed (e.g. the demo catalogue loaded from the app) are not deleted.
 *   Their original stock/sold/rating/reviewCount are saved once in `seedBackup` and restored by --clear.
 * - Documents have the same shape the app writes (see src/lib/api.ts: placeOrder, advanceOrder,
 *   cancelOrder, createEmployee, registerCustomer, seedCatalog, submitReview).
 * - Afterwards product `sold` = units in all non-cancelled orders; `rating`/`reviewCount` match
 *   the review documents.
 * - The store owner must exist (set up in the app first): employees get createdBy = owner uid.
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Reuse the app's demo catalogue (Node 22.18+ runs .ts files directly). Hide Node's notice
// about the app's package.json not being an ES module; it is harmless here.
const emitWarning = process.emitWarning;
process.emitWarning = (w, ...rest) =>
  String(w).includes('Module type of') ? undefined : emitWarning.call(process, w, ...rest);
const { DEMO_PRODUCTS } = await import('../src/lib/catalog.ts');

const require = createRequire(import.meta.url);
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore, Timestamp, FieldValue } = require('firebase-admin/firestore');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run');
const CLEAR = args.has('--clear');

// ───────────────────────── connect ─────────────────────────
function connect() {
  const keyPath = process.env.SEED_SERVICE_ACCOUNT || process.env.VOLT_AGENT_SA;
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    const projectId = JSON.parse(readFileSync(resolve(ROOT, 'android/app/google-services.json'), 'utf8'))
      .project_info.project_id;
    initializeApp({ projectId });
    console.log(`Using the Firestore emulator at ${process.env.FIRESTORE_EMULATOR_HOST} (project ${projectId})`);
  } else {
    if (!keyPath) {
      console.error('Set SEED_SERVICE_ACCOUNT to the path of a service-account JSON key (see ai-agent/README.md).');
      process.exit(1);
    }
    const sa = JSON.parse(readFileSync(keyPath, 'utf8'));
    initializeApp({ credential: cert(sa) });
    console.log(`Using Firestore project ${sa.project_id}`);
  }
  return getFirestore();
}

// ───────────────────────── deterministic randomness ─────────────────────────
// Same seed → same data on every run (idempotent). Only dates move with "now".
function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261211);
const between = (a, b) => a + rand() * (b - a);
const int = (a, b) => Math.floor(between(a, b + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
function weighted(items, weightOf) {
  const total = items.reduce((s, x) => s + weightOf(x), 0);
  let r = rand() * total;
  for (const x of items) {
    r -= weightOf(x);
    if (r <= 0) return x;
  }
  return items[items.length - 1];
}
const pad = (n, w) => String(n).padStart(w, '0');
const DAY = 86_400_000;
const HOUR = 3_600_000;

// ───────────────────────── same money logic as src/lib/api.ts ─────────────────────────
// Keep in sync with priceBreakdown() in src/lib/api.ts.
const SHIPPING_FREE_ABOVE = 999;
const SHIPPING_FEE = 79;
const TAX_RATE = 0.18;
function priceBreakdown(items) {
  const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
  const shipping = subtotal === 0 || subtotal >= SHIPPING_FREE_ABOVE ? 0 : SHIPPING_FEE;
  const tax = Math.round(subtotal - subtotal / (1 + TAX_RATE));
  return { subtotal, shipping, tax, total: subtotal + shipping };
}
const makeOrderNo = (ms, used) => {
  for (;;) {
    const no = 'VLT-' + ms.toString(36).toUpperCase().slice(-6) + int(10, 99);
    if (!used.has(no)) {
      used.add(no);
      return no;
    }
  }
};

// ───────────────────────── static test data ─────────────────────────
const FIRST = ['Aarav', 'Vivaan', 'Aditya', 'Vihaan', 'Arjun', 'Sai', 'Reyansh', 'Ayaan', 'Krishna', 'Ishaan',
  'Rohan', 'Kabir', 'Dhruv', 'Kartik', 'Nikhil', 'Rahul', 'Siddharth', 'Varun', 'Yash', 'Pranav',
  'Ananya', 'Diya', 'Aadhya', 'Saanvi', 'Isha', 'Kavya', 'Meera', 'Priya', 'Riya', 'Sneha',
  'Pooja', 'Neha', 'Shreya', 'Tanvi', 'Aditi', 'Divya', 'Lakshmi', 'Nandini', 'Pallavi', 'Swati'];
const LAST = ['Sharma', 'Verma', 'Iyer', 'Nair', 'Reddy', 'Patel', 'Shah', 'Mehta', 'Gupta', 'Singh',
  'Kumar', 'Rao', 'Menon', 'Pillai', 'Desai', 'Joshi', 'Kulkarni', 'Banerjee', 'Chatterjee', 'Das',
  'Bose', 'Malhotra', 'Kapoor', 'Agarwal', 'Bhat', 'Hegde', 'Naidu', 'Shetty', 'Mishra', 'Pandey'];
const PLACES = [
  { city: 'Bengaluru', state: 'Karnataka', pin: 560001, w: 16 },
  { city: 'Mumbai', state: 'Maharashtra', pin: 400001, w: 14 },
  { city: 'Pune', state: 'Maharashtra', pin: 411001, w: 8 },
  { city: 'New Delhi', state: 'Delhi', pin: 110001, w: 12 },
  { city: 'Hyderabad', state: 'Telangana', pin: 500001, w: 10 },
  { city: 'Chennai', state: 'Tamil Nadu', pin: 600001, w: 9 },
  { city: 'Kolkata', state: 'West Bengal', pin: 700001, w: 7 },
  { city: 'Ahmedabad', state: 'Gujarat', pin: 380001, w: 6 },
  { city: 'Jaipur', state: 'Rajasthan', pin: 302001, w: 5 },
  { city: 'Kochi', state: 'Kerala', pin: 682001, w: 4 },
  { city: 'Lucknow', state: 'Uttar Pradesh', pin: 226001, w: 4 },
];
const STREETS = ['MG Road', 'Residency Road', 'Station Road', 'Park Street', 'Linking Road', 'Anna Salai',
  'Brigade Road', 'Ring Road', 'Church Street', 'Lake View Road', 'Temple Street', 'Market Road'];
const AREAS = ['Near City Mall', 'Opp. Metro Station', 'Behind Post Office', '', '', 'Sector 4', 'Phase 2'];
const EMPLOYEES = [
  { name: 'Ravi Kumar', position: 'Store associate', active: true },
  { name: 'Fatima Sheikh', position: 'Inventory manager', active: true },
  { name: 'Arun Pillai', position: 'Order fulfilment', active: true },
  { name: 'Sunita Rao', position: 'Customer support', active: false },
];
const CANCEL_REASONS = ['Ordered by mistake', 'Found a better price elsewhere', 'Delivery too slow',
  'Changed my mind', 'Payment issue', 'Wanted a different colour', 'Item no longer needed'];
const REVIEW_TEXT = {
  5: ['Excellent product, totally worth it.', 'Superb quality and fast delivery!', 'Love it. Works perfectly.',
    'Best purchase this year.', 'Exactly as described, very happy.', 'Premium feel and great performance.'],
  4: ['Very good, minor niggles.', 'Good value for money.', 'Works well, packaging could be better.',
    'Happy with it overall.', 'Solid product, battery could be better.'],
  3: ['It is okay for the price.', 'Average. Does the job.', 'Decent but expected more.'],
  2: ['Not great, had some issues.', 'Quality could be much better.'],
  1: ['Stopped working in a week.', 'Very disappointed, returned it.'],
};
// Extra variants of catalogue products (name of the base product → variant changes).
const VARIANT_SPECS = {
  phones: [['256 GB', 1.12], ['512 GB', 1.28], ['Midnight Black', 1], ['Blue', 1]],
  computers: [['32 GB RAM', 1.18], ['1 TB SSD', 1.12], ['Space Grey', 1]],
  audio: [['Black', 1], ['White', 1], ['Limited Edition', 1.1]],
  wearables: [['45 mm', 1.08], ['Cellular', 1.2]],
  gaming: [['Bundle Edition', 1.15], ['White', 1]],
  cameras: [['Body only', 0.88], ['with 18-55 mm Kit', 1]],
  accessories: [['Graphite', 1], ['Pale Grey', 1]],
  home: [['65"', 1.35], ['Starter Pack', 0.85]],
};

// ───────────────────────── helpers ─────────────────────────
async function deleteQueryInBatches(db, q, label) {
  let n = 0;
  if (DRY) n = (await q.count().get()).data().count;
  while (!DRY) {
    const s = await q.limit(400).get();
    if (s.empty) break;
    const b = db.batch();
    s.docs.forEach((d) => b.delete(d.ref));
    await b.commit();
    n += s.size;
  }
  if (n) console.log(`  ${DRY ? 'would delete' : 'deleted'} ${n} ${label}`);
  return n;
}

async function writeAll(db, writes) {
  // writes: [{ ref, data, merge? }]
  if (DRY) return;
  for (let i = 0; i < writes.length; i += 400) {
    const b = db.batch();
    for (const w of writes.slice(i, i + 400)) b.set(w.ref, w.data, w.merge ? { merge: true } : {});
    await b.commit();
    process.stdout.write(`\r  wrote ${Math.min(i + 400, writes.length)}/${writes.length}`);
  }
  process.stdout.write('\n');
}

const roundTo = (n, step) => Math.round(n / step) * step;

// ───────────────────────── --clear ─────────────────────────
async function clear(db) {
  console.log(DRY ? 'Dry run: nothing is deleted.' : 'Removing seeded data…');
  await deleteQueryInBatches(db, db.collectionGroup('reviews').where('seed', '==', true), 'seeded reviews');
  await deleteQueryInBatches(db, db.collection('orders').where('seed', '==', true), 'seeded orders');
  await deleteQueryInBatches(db, db.collection('users').where('seed', '==', true), 'seeded users');
  await deleteQueryInBatches(db, db.collection('products').where('seed', '==', true), 'seeded products');

  // Restore products that existed before seeding.
  const backed = await db.collection('products').where('seedBackup.saved', '==', true).get();
  if (!DRY && !backed.empty) {
    const b = db.batch();
    backed.docs.forEach((d) => {
      const { saved, added = [], ...orig } = d.data().seedBackup;
      const patch = { ...orig, seedBackup: FieldValue.delete() };
      added.forEach((f) => (patch[f] = FieldValue.delete()));
      b.update(d.ref, patch);
    });
    await b.commit();
  }
  if (!backed.empty) console.log(`  ${DRY ? 'would restore' : 'restored'} ${backed.size} existing products`);
  console.log('Done. Real (non-seeded) documents were not touched.');
}

// ───────────────────────── seed ─────────────────────────
async function seed(db) {
  const now = Date.now();
  const cfg = await db.doc('config/store').get();
  if (!cfg.exists || !cfg.data().ownerUid) {
    console.error('No store owner yet. Open the app, set up the owner account ("First time here?"), then run this again.');
    process.exit(1);
  }
  const ownerUid = cfg.data().ownerUid;
  const ownerSnap = await db.doc(`users/${ownerUid}`).get();
  const ownerName = ownerSnap.exists ? ownerSnap.data().name : 'Owner';

  const writes = [];
  const add = (ref, data, merge = false) => writes.push({ ref, data, merge });

  // ── Products: the 36 catalogue products (load missing ones) + 24 variants ──
  const existingSnap = await db.collection('products').get();
  const existing = new Map(); // name → { ref, data }
  existingSnap.docs.forEach((d) => existing.set(d.data().name, { ref: d.ref, data: d.data(), id: d.id }));

  const products = []; // working copies: { id, ref, isNew, data }
  DEMO_PRODUCTS.forEach((p, i) => {
    const found = existing.get(p.name);
    if (found && !found.data.seed) {
      products.push({ id: found.id, ref: found.ref, isNew: false, data: { ...found.data } });
    } else {
      const id = `seed-cat-${pad(i + 1, 2)}`;
      products.push({
        id,
        ref: db.doc(`products/${id}`),
        isNew: true,
        data: { ...p, createdAt: Timestamp.fromMillis(now - (130 + i) * DAY), updatedAt: Timestamp.fromMillis(now) },
      });
    }
  });

  // 3 variants per category, spread across all categories (8 × 3 = 24).
  const byCat = {};
  DEMO_PRODUCTS.forEach((p) => (byCat[p.category] = byCat[p.category] || []).push(p));
  let v = 0;
  Object.keys(VARIANT_SPECS).forEach((cat) => {
    const bases = byCat[cat] || [];
    for (let k = 0; k < 3; k++) {
      const base = bases[k % bases.length];
      const [suffix, factor] = VARIANT_SPECS[cat][k % VARIANT_SPECS[cat].length];
      v++;
      const id = `seed-var-${pad(v, 2)}`;
      const price = roundTo(base.price * factor, 10) - (base.price > 1000 ? 10 : 1);
      products.push({
        id,
        ref: db.doc(`products/${id}`),
        isNew: true,
        data: {
          ...base,
          name: `${base.name} (${suffix})`,
          price,
          mrp: Math.max(price, roundTo(base.mrp * factor, 100)),
          featured: v % 9 === 1,
          specs: { ...base.specs, Variant: suffix },
          createdAt: Timestamp.fromMillis(now - int(20, 110) * DAY),
          updatedAt: Timestamp.fromMillis(now),
        },
      });
    }
  });

  // Popularity: cheaper things and accessories/audio sell more often.
  const CAT_POP = { accessories: 3, audio: 2.6, phones: 2, wearables: 1.6, gaming: 1.3, computers: 1, home: 0.9, cameras: 0.7 };
  products.forEach((p) => {
    p.pop = (CAT_POP[p.data.category] || 1) * Math.pow(p.data.price, -0.35) * between(0.5, 1.6);
  });

  // ── Customers (60) ──
  const customers = [];
  const usedEmails = new Set();
  for (let i = 1; i <= 60; i++) {
    const first = FIRST[(i * 7) % FIRST.length];
    const last = LAST[(i * 11) % LAST.length];
    const name = `${first} ${last}`;
    let email = `${first}.${last}`.toLowerCase() + '@example.com';
    if (usedEmails.has(email)) email = `${first}.${last}${i}`.toLowerCase() + '@example.com';
    usedEmails.add(email);
    const place = weighted(PLACES, (x) => x.w);
    const phone = `9${int(100000000, 899999999)}`;
    const id = `seed-cust-${pad(i, 2)}`;
    // The first 25 customers are older than 120 days, so the oldest orders have buyers.
    const createdAt = now - (i <= 25 ? between(121, 180) : between(1, 180)) * DAY;
    const address = {
      fullName: name,
      phone,
      line1: `${int(1, 250)}, ${pick(STREETS)}`,
      line2: pick(AREAS),
      city: place.city,
      state: place.state,
      pincode: String(place.pin + int(0, 98)),
    };
    // Some customers buy far more often than others.
    customers.push({ id, name, email, phone, address, createdAt, freq: between(0.3, 1) ** 2 * 4 + 0.2 });
    add(db.doc(`users/${id}`), {
      name,
      email,
      phone,
      role: 'customer',
      active: true,
      address,
      createdAt: Timestamp.fromMillis(createdAt),
      seed: true,
    });
  }
  // ── Employees (4, one inactive) ──
  EMPLOYEES.forEach((e, i) => {
    const id = `seed-emp-${i + 1}`;
    const first = e.name.split(' ')[0].toLowerCase();
    add(db.doc(`users/${id}`), {
      name: e.name,
      email: `${first}@volt.example.com`,
      phone: `98${int(10000000, 99999999)}`,
      position: e.position,
      role: 'employee',
      active: e.active,
      address: null,
      createdBy: ownerUid,
      createdAt: Timestamp.fromMillis(now - (160 - i * 12) * DAY),
      ...(e.active ? {} : { updatedAt: Timestamp.fromMillis(now - 20 * DAY) }),
      seed: true,
    });
  });
  // Who processes orders: active staff mostly; the inactive one only before she left (20 days ago).
  const staffAt = (ms) => {
    const pool = [
      { name: EMPLOYEES[0].name, w: 4 },
      { name: EMPLOYEES[1].name, w: 2 },
      { name: EMPLOYEES[2].name, w: 4 },
      { name: ownerName, w: 1 },
    ];
    if (ms < now - 20 * DAY) pool.push({ name: EMPLOYEES[3].name, w: 3 });
    return weighted(pool, (x) => x.w).name;
  };

  // ── Orders (~600 over 120 days) ──
  const FESTIVAL_START = 52; // days ago; a 7-day sale spike (e.g. Diwali week)
  const dayWeights = [];
  for (let d = 119; d >= 0; d--) {
    const date = new Date(now - d * DAY);
    const dow = date.getDay();
    let w = dow === 0 || dow === 6 ? 1.6 : 1;
    if (d <= FESTIVAL_START && d > FESTIVAL_START - 7) w *= 3;
    w *= 1 + (119 - d) / 400; // slow growth over time
    dayWeights.push({ d, w });
  }
  const totalW = dayWeights.reduce((s, x) => s + x.w, 0);
  const TARGET = 600;
  let carry = 0;
  const orderTimes = [];
  dayWeights.forEach(({ d, w }) => {
    const exact = (TARGET * w) / totalW + carry;
    const n = Math.round(exact);
    carry = exact - n;
    for (let k = 0; k < n; k++) {
      const dayStart = new Date(now - d * DAY);
      dayStart.setHours(9, 0, 0, 0);
      let t = dayStart.getTime() + between(0, 14) * HOUR;
      if (t > now - 10 * 60_000) t = now - between(10, 600) * 60_000;
      orderTimes.push(t);
    }
  });
  orderTimes.sort((a, b) => a - b);

  const usedNos = new Set();
  const orders = [];
  orderTimes.forEach((t, i) => {
    const eligible = customers.filter((c) => c.createdAt < t);
    const cust = weighted(eligible.length ? eligible : customers, (c) => c.freq);
    const lineCount = weighted([1, 2, 3, 4], (n) => ({ 1: 55, 2: 28, 3: 12, 4: 5 })[n]);
    const chosen = new Set();
    while (chosen.size < lineCount) chosen.add(weighted(products, (p) => p.pop));
    const items = [...chosen].map((p) => ({
      productId: p.id,
      name: p.data.name,
      brand: p.data.brand,
      category: p.data.category,
      image: p.data.images?.[0] || null,
      price: p.data.price,
      qty: weighted([1, 2, 3], (q) => ({ 1: 85, 2: 12, 3: 3 })[q]),
    }));
    const totals = priceBreakdown(items);
    const method = weighted(['upi', 'card', 'cod'], (m) => ({ upi: 50, card: 30, cod: 20 })[m]);

    // Walk the status flow with increasing timestamps; stop at "now".
    const steps = [
      ['confirmed', between(0.3, 6)],
      ['packed', between(2, 20)],
      ['shipped', between(4, 30)],
      ['delivered', between(24, 96)],
    ];
    const history = [{ status: 'placed', at: t, by: cust.name }];
    let at = t;
    const cancel = rand() < 0.09;
    const cancelAfter = cancel ? weighted([0, 1, 2], (k) => ({ 0: 55, 1: 30, 2: 15 })[k]) : -1; // steps done before cancelling
    // Orders of the last 4 days are still being worked on: stop them at a random stage.
    const ageDays = (now - t) / DAY;
    const maxSteps = ageDays < 4 ? weighted([0, 1, 2, 3], (k) => [3, 3, 3, 4][k] * (k <= ageDays + 1 ? 1 : 0.2)) : 4;
    for (let s = 0; s < steps.length; s++) {
      if (s >= maxSteps) break;
      if (cancel && s === cancelAfter) break;
      const next = at + steps[s][1] * HOUR;
      if (next > now) break;
      at = next;
      history.push({ status: steps[s][0], at, by: staffAt(at) });
    }
    let status = history[history.length - 1].status;
    let cancelReason;
    if (cancel) {
      const cAt = Math.min(at + between(0.5, 12) * HOUR, now - 60_000);
      if (cAt > at) {
        const byCustomer = history.length === 1 || rand() < 0.6;
        history.push({ status: 'cancelled', at: cAt, by: byCustomer ? cust.name : staffAt(cAt) });
        status = 'cancelled';
        cancelReason = pick(CANCEL_REASONS);
        at = cAt;
      }
    }
    const id = `seed-order-${pad(i + 1, 4)}`;
    const order = {
      orderNo: makeOrderNo(t, usedNos),
      userId: cust.id,
      customer: { name: cust.name, email: cust.email, phone: cust.phone },
      items,
      itemCount: items.reduce((s, x) => s + x.qty, 0),
      ...totals,
      address: cust.address,
      payment: { method, status: method === 'cod' && status !== 'delivered' ? 'pending' : 'paid' },
      status,
      history: history.map((h) => ({ ...h, at: Timestamp.fromMillis(h.at) })),
      ...(cancelReason !== undefined ? { cancelReason } : {}),
      createdAt: Timestamp.fromMillis(t),
      updatedAt: Timestamp.fromMillis(at),
      seed: true,
    };
    orders.push({ id, order, cust, deliveredAt: status === 'delivered' ? at : null });
    add(db.doc(`orders/${id}`), order);
  });

  // ── Reviews (~150) from customers who received the product ──
  const reviews = new Map(); // `${productId}/${custId}` → review
  const delivered = orders.filter((o) => o.deliveredAt);
  let guard = 0;
  while (reviews.size < 150 && guard++ < 5000) {
    const o = pick(delivered);
    const item = pick(o.order.items);
    const key = `${item.productId}/${o.cust.id}`;
    if (reviews.has(key)) continue;
    const rating = weighted([5, 4, 3, 2, 1], (r) => ({ 5: 45, 4: 33, 3: 12, 2: 6, 1: 4 })[r]);
    const createdAt = Math.min(o.deliveredAt + between(6, 240) * HOUR, now - 60_000);
    reviews.set(key, { productId: item.productId, custId: o.cust.id, rating, text: pick(REVIEW_TEXT[rating]), userName: o.cust.name, createdAt });
  }
  reviews.forEach((r) =>
    add(db.doc(`products/${r.productId}/reviews/${r.custId}`), {
      rating: r.rating,
      text: r.text,
      userName: r.userName,
      createdAt: Timestamp.fromMillis(r.createdAt),
      seed: true,
    })
  );

  // ── Product totals consistent with orders and reviews ──
  // sold = units in every non-cancelled order (real orders included).
  const sold = new Map();
  const countOrder = (o) => {
    if (o.status === 'cancelled') return;
    (o.items || []).forEach((it) => sold.set(it.productId, (sold.get(it.productId) || 0) + it.qty));
  };
  orders.forEach((o) => countOrder(o.order));
  const realOrders = await db.collection('orders').get();
  realOrders.docs.filter((d) => !d.data().seed).forEach((d) => countOrder(d.data()));

  // rating/reviewCount = real reviews + seeded reviews of that product.
  const reviewStats = new Map();
  const addStat = (pid, rating) => {
    const s = reviewStats.get(pid) || { n: 0, sum: 0 };
    s.n++;
    s.sum += rating;
    reviewStats.set(pid, s);
  };
  reviews.forEach((r) => addStat(r.productId, r.rating));
  const realReviews = await db.collectionGroup('reviews').get();
  realReviews.docs
    .filter((d) => !d.data().seed && !reviews.has(`${d.ref.parent.parent.id}/${d.id}`))
    .forEach((d) => addStat(d.ref.parent.parent.id, d.data().rating));

  // Stock: ~6 sold out, ~8 low (1–5), the rest healthy.
  const shuffled = products.map((p, i) => ({ p, k: (i * 37) % products.length }));
  shuffled.sort((a, b) => a.k - b.k);
  shuffled.forEach(({ p }, i) => {
    const d = p.data;
    const stock = i < 6 ? 0 : i < 14 ? int(1, 5) : int(8, d.price > 50000 ? 30 : 80);
    const st = reviewStats.get(p.id);
    const patch = {
      stock,
      sold: sold.get(p.id) || 0,
      rating: st ? Math.round((st.sum / st.n) * 10) / 10 : 0,
      reviewCount: st ? st.n : 0,
      costPrice: roundTo(d.price * between(0.6, 0.85), 10),
      lowStockThreshold: d.price > 50000 ? 3 : d.category === 'accessories' ? 10 : 5,
    };
    if (p.isNew) {
      add(p.ref, { ...d, ...patch, seed: true });
    } else {
      // Existing product: remember the original values once, so --clear can restore them.
      if (!d.seedBackup) {
        patch.seedBackup = {
          saved: true,
          stock: d.stock ?? 0,
          sold: d.sold ?? 0,
          rating: d.rating ?? 0,
          reviewCount: d.reviewCount ?? 0,
          added: ['costPrice', 'lowStockThreshold'].filter((f) => d[f] === undefined),
        };
      }
      add(p.ref, patch, true);
    }
  });

  // ── Remove seeded docs from an older run that this run doesn't produce ──
  const keep = new Set(writes.map((w) => w.ref.path));
  const stale = [];
  for (const q of [
    db.collection('orders').where('seed', '==', true),
    db.collection('users').where('seed', '==', true),
    db.collection('products').where('seed', '==', true),
    db.collectionGroup('reviews').where('seed', '==', true),
  ]) {
    (await q.get()).docs.forEach((d) => !keep.has(d.ref.path) && stale.push(d.ref));
  }

  // ── Summary ──
  const st = (s) => orders.filter((o) => o.order.status === s).length;
  const revenue = orders.filter((o) => o.order.status !== 'cancelled').reduce((s, o) => s + o.order.total, 0);
  console.log(`Owner: ${ownerName}`);
  console.log(`Products: ${products.length} (${products.filter((p) => p.isNew).length} new, ${products.filter((p) => !p.isNew).length} existing updated)`);
  console.log(`Customers: ${customers.length} · Employees: ${EMPLOYEES.length} (1 inactive)`);
  console.log(`Orders: ${orders.length} · ` + ['placed', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'].map((s) => `${s} ${st(s)}`).join(', '));
  console.log(`Revenue (not cancelled): ₹${revenue.toLocaleString('en-IN')}`);
  console.log(`Reviews: ${reviews.size} · stale seeded docs to remove: ${stale.length}`);
  console.log(`Writes: ${writes.length + stale.length}${DRY ? ' (dry run: nothing written)' : ''}`);

  if (!DRY && stale.length) {
    for (let i = 0; i < stale.length; i += 400) {
      const b = db.batch();
      stale.slice(i, i + 400).forEach((r) => b.delete(r));
      await b.commit();
    }
  }
  await writeAll(db, writes);
  if (!DRY) console.log('Done.');
}

const db = connect();
await (CLEAR ? clear(db) : seed(db));
process.exit(0);
