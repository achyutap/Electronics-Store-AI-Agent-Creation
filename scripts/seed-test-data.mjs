#!/usr/bin/env node
/**
 * DEV ONLY: wipes the store's data and fills Firestore with a year of realistic test data, so the
 * Assistant has something worth analysing. FOR A TEST PROJECT ONLY: it deletes data.
 *
 *   node scripts/seed-test-data.mjs            # wipe + fill (asks nothing; test project only)
 *   node scripts/seed-test-data.mjs --dry-run  # only print what it would create
 *   node scripts/seed-test-data.mjs --clear    # only wipe
 *
 * Kept: the owner (config/store.ownerUid: Auth account and profile), config/store, assistantChats.
 * Deleted: every other user (Firestore profile with cart/wishlist + Auth account), all products
 * (with reviews) and all orders. Then it creates:
 *   ~150 products in 14 categories, 450 customers, 12 employees (2 have left), ~2,800 orders over
 *   365 days handled step by step by the employees, ~1,000 reviews, carts and wishlists.
 * Test logins (password TEST_PASSWORD below): the owner, every employee, and one customer.
 *
 * Credentials: a service-account key with Auth + Firestore admin rights, path in SEED_SERVICE_ACCOUNT
 * (falls back to VOLT_AGENT_SA). Same seed → same data (dates move with "now").
 * Documents have the shapes the app writes (src/lib/api.ts) plus `seed: true`.
 * Firestore free tier: one run is about 6,000 writes (daily limit 20,000).
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { EXTRA_PRODUCTS, VARIANTS } from './seed-catalog.mjs';

const emitWarning = process.emitWarning;
process.emitWarning = (w, ...rest) =>
  String(w).includes('Module type of') ? undefined : emitWarning.call(process, w, ...rest);
const { DEMO_PRODUCTS, CATEGORIES } = await import('../src/lib/catalog.ts');

const require = createRequire(import.meta.url);
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');

const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run');
const CLEAR = args.has('--clear');

export const TEST_PASSWORD = 'Volt@12345';
const TEST_EMPLOYEE_EMAIL = 'ravi@volt.example.com';
const TEST_CUSTOMER_EMAIL = 'aarav@example.com';

// ───────────────────────── connect ─────────────────────────
const keyPath = process.env.SEED_SERVICE_ACCOUNT || process.env.VOLT_AGENT_SA;
if (!keyPath) {
  console.error('Set SEED_SERVICE_ACCOUNT to the path of a service-account JSON key (see ai-agent/README.md).');
  process.exit(1);
}
const sa = JSON.parse(readFileSync(keyPath, 'utf8'));
initializeApp({ credential: cert(sa) });
const db = getFirestore();
const auth = getAuth();
console.log(`Firestore project ${sa.project_id}${DRY ? ' (dry run: nothing is changed)' : ''}`);

// ───────────────────────── deterministic randomness ─────────────────────────
function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261212);
const between = (a, b) => a + rand() * (b - a);
const int = (a, b) => Math.floor(between(a, b + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const chance = (p) => rand() < p;
function weighted(items, weightOf) {
  let total = 0;
  for (const x of items) total += weightOf(x);
  let r = rand() * total;
  for (const x of items) {
    r -= weightOf(x);
    if (r <= 0) return x;
  }
  return items[items.length - 1];
}
const pad = (n, w) => String(n).padStart(w, '0');
const roundTo = (n, step) => Math.round(n / step) * step;
const DAY = 86_400_000;
const HOUR = 3_600_000;
const NOW = Date.now();
const ts = (ms) => Timestamp.fromMillis(Math.round(ms));

// ───────────────────────── same money logic as src/lib/api.ts ─────────────────────────
const SHIPPING_FREE_ABOVE = 999;
const SHIPPING_FEE = 79;
const TAX_RATE = 0.18;
function priceBreakdown(items) {
  const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
  const shipping = subtotal === 0 || subtotal >= SHIPPING_FREE_ABOVE ? 0 : SHIPPING_FEE;
  const tax = Math.round(subtotal - subtotal / (1 + TAX_RATE));
  return { subtotal, shipping, tax, total: subtotal + shipping };
}

// ───────────────────────── people and places ─────────────────────────
const FIRST = ['Aarav', 'Vivaan', 'Aditya', 'Vihaan', 'Arjun', 'Sai', 'Reyansh', 'Ayaan', 'Krishna', 'Ishaan',
  'Rohan', 'Kabir', 'Dhruv', 'Kartik', 'Nikhil', 'Rahul', 'Siddharth', 'Varun', 'Yash', 'Pranav', 'Manish',
  'Harsh', 'Gaurav', 'Akash', 'Abhishek', 'Tarun', 'Naveen', 'Suresh', 'Mohit', 'Farhan', 'Joseph', 'Gurpreet',
  'Ananya', 'Diya', 'Aadhya', 'Saanvi', 'Isha', 'Kavya', 'Meera', 'Priya', 'Riya', 'Sneha', 'Zoya', 'Fiona',
  'Pooja', 'Neha', 'Shreya', 'Tanvi', 'Aditi', 'Divya', 'Lakshmi', 'Nandini', 'Pallavi', 'Swati', 'Harpreet',
  'Bhavna', 'Ritika', 'Sakshi', 'Simran', 'Trisha', 'Anjali', 'Keerthi', 'Revathi', 'Sana'];
const LAST = ['Sharma', 'Verma', 'Iyer', 'Nair', 'Reddy', 'Patel', 'Shah', 'Mehta', 'Gupta', 'Singh',
  'Kumar', 'Rao', 'Menon', 'Pillai', 'Desai', 'Joshi', 'Kulkarni', 'Banerjee', 'Chatterjee', 'Das',
  'Bose', 'Malhotra', 'Kapoor', 'Agarwal', 'Bhat', 'Hegde', 'Naidu', 'Shetty', 'Mishra', 'Pandey',
  'Khan', 'Fernandes', "D'Souza", 'Gill', 'Sethi', 'Chopra', 'Thakur', 'Yadav', 'Saxena', 'Jain'];
// tier 1 = metro: faster delivery, more prepaid.
const PLACES = [
  { city: 'Bengaluru', state: 'Karnataka', pin: 560001, w: 16, tier: 1 },
  { city: 'Mumbai', state: 'Maharashtra', pin: 400001, w: 14, tier: 1 },
  { city: 'New Delhi', state: 'Delhi', pin: 110001, w: 12, tier: 1 },
  { city: 'Hyderabad', state: 'Telangana', pin: 500001, w: 10, tier: 1 },
  { city: 'Chennai', state: 'Tamil Nadu', pin: 600001, w: 9, tier: 1 },
  { city: 'Pune', state: 'Maharashtra', pin: 411001, w: 8, tier: 1 },
  { city: 'Kolkata', state: 'West Bengal', pin: 700001, w: 7, tier: 1 },
  { city: 'Ahmedabad', state: 'Gujarat', pin: 380001, w: 6, tier: 2 },
  { city: 'Gurugram', state: 'Haryana', pin: 122001, w: 5, tier: 1 },
  { city: 'Noida', state: 'Uttar Pradesh', pin: 201301, w: 4, tier: 1 },
  { city: 'Jaipur', state: 'Rajasthan', pin: 302001, w: 5, tier: 2 },
  { city: 'Kochi', state: 'Kerala', pin: 682001, w: 4, tier: 2 },
  { city: 'Lucknow', state: 'Uttar Pradesh', pin: 226001, w: 4, tier: 2 },
  { city: 'Chandigarh', state: 'Chandigarh', pin: 160017, w: 3, tier: 2 },
  { city: 'Indore', state: 'Madhya Pradesh', pin: 452001, w: 3, tier: 2 },
  { city: 'Coimbatore', state: 'Tamil Nadu', pin: 641001, w: 3, tier: 2 },
  { city: 'Mysuru', state: 'Karnataka', pin: 570001, w: 2, tier: 2 },
  { city: 'Visakhapatnam', state: 'Andhra Pradesh', pin: 530001, w: 2, tier: 2 },
  { city: 'Bhubaneswar', state: 'Odisha', pin: 751001, w: 2, tier: 2 },
  { city: 'Nagpur', state: 'Maharashtra', pin: 440001, w: 2, tier: 2 },
  { city: 'Patna', state: 'Bihar', pin: 800001, w: 2, tier: 3 },
  { city: 'Guwahati', state: 'Assam', pin: 781001, w: 1.5, tier: 3 },
  { city: 'Dehradun', state: 'Uttarakhand', pin: 248001, w: 1.5, tier: 3 },
  { city: 'Ranchi', state: 'Jharkhand', pin: 834001, w: 1, tier: 3 },
  { city: 'Mangaluru', state: 'Karnataka', pin: 575001, w: 1, tier: 3 },
];
const STREETS = ['MG Road', 'Residency Road', 'Station Road', 'Park Street', 'Linking Road', 'Anna Salai',
  'Brigade Road', 'Ring Road', 'Church Street', 'Lake View Road', 'Temple Street', 'Market Road', 'Nehru Nagar',
  'Gandhi Road', 'Hill View Layout', '5th Cross', 'Sector 21', 'Civil Lines'];
const AREAS = ['Near City Mall', 'Opp. Metro Station', 'Behind Post Office', '', '', 'Phase 2', 'Block C', 'Flat 402'];

// steps: which order steps this person does. speed: hours multiplier (lower = faster).
const EMPLOYEES = [
  { name: 'Ravi Kumar', position: 'Store manager', joined: 380, left: null, speed: 0.8, w: 2, steps: ['confirm', 'cancel'], email: TEST_EMPLOYEE_EMAIL },
  { name: 'Fatima Sheikh', position: 'Inventory manager', joined: 372, left: null, speed: 0.9, w: 3, steps: ['pack'] },
  { name: 'Arun Pillai', position: 'Order fulfilment', joined: 365, left: null, speed: 1.0, w: 4, steps: ['pack', 'ship'], backup: ['deliver'] },
  { name: 'Sunita Rao', position: 'Customer support', joined: 360, left: 60, speed: 1.35, w: 3, steps: ['confirm', 'cancel'] },
  { name: 'Deepak Yadav', position: 'Order fulfilment', joined: 300, left: null, speed: 0.75, w: 4, steps: ['pack', 'ship'] },
  { name: 'Meena Iyer', position: 'Customer support', joined: 280, left: null, speed: 1.0, w: 4, steps: ['confirm', 'cancel'] },
  { name: 'Karan Malhotra', position: 'Delivery coordinator', joined: 250, left: null, speed: 1.15, w: 4, steps: ['ship', 'deliver'] },
  { name: 'Pooja Nair', position: 'Store associate', joined: 200, left: null, speed: 1.2, w: 2, steps: ['confirm', 'pack'] },
  { name: 'Imran Khan', position: 'Delivery coordinator', joined: 150, left: null, speed: 0.85, w: 4, steps: ['ship', 'deliver'] },
  { name: 'Anjali Gupta', position: 'Store associate', joined: 120, left: null, speed: 1.0, w: 3, steps: ['confirm', 'pack'] },
  { name: 'Vikram Singh', position: 'Order fulfilment', joined: 95, left: 25, speed: 1.7, w: 3, steps: ['pack', 'ship'] },
  { name: 'Neha Joshi', position: 'Customer support', joined: 30, left: null, speed: 1.1, w: 3, steps: ['confirm', 'cancel'] },
];

const CUSTOMER_CANCEL = ['Ordered by mistake', 'Found a better price elsewhere', 'Delivery too slow',
  'Changed my mind', 'Wanted a different colour', 'Item no longer needed', 'Ordered the wrong model'];
const STAFF_CANCEL = ['Out of stock at the warehouse', 'Address not serviceable', 'Customer unreachable for COD confirmation',
  'Payment could not be verified', 'Suspected duplicate order'];
const REVIEW_TEXT = {
  5: ['Excellent product, totally worth it.', 'Superb quality and fast delivery!', 'Love it. Works perfectly.',
    'Best purchase this year.', 'Exactly as described, very happy.', 'Premium feel and great performance.',
    'Packed well and delivered a day early.', 'Genuine product, thanks Volt!'],
  4: ['Very good, minor niggles.', 'Good value for money.', 'Works well, packaging could be better.',
    'Happy with it overall.', 'Solid product, battery could be better.', 'Good, but delivery took a while.'],
  3: ['It is okay for the price.', 'Average. Does the job.', 'Decent but expected more.', 'Gets warm with heavy use.'],
  2: ['Not great, had some issues.', 'Quality could be much better.', 'Box was damaged, product works.',
    'Disconnects often.'],
  1: ['Stopped working in a week.', 'Very disappointed, returned it.', 'Received a defective unit.',
    'Does not match the description.'],
};

// ───────────────────────── calendar ─────────────────────────
// Sales windows (month is 1-12) → overall demand boost, per-category extra boost and price cut.
const EVENTS = [
  { name: 'New Year sale', from: [12, 26], to: [1, 2], boost: 1.6, cut: 0.06 },
  { name: 'Republic Day sale', from: [1, 20], to: [1, 26], boost: 1.9, cut: 0.08, cats: { phones: 1.3, tv: 1.4 } },
  { name: 'Holi', from: [3, 1], to: [3, 4], boost: 1.2, cut: 0 },
  { name: 'Summer sale', from: [5, 10], to: [5, 16], boost: 1.5, cut: 0.07, cats: { computers: 1.5, tablets: 1.4 } },
  { name: 'Back to college', from: [7, 1], to: [7, 20], boost: 1.25, cut: 0.04, cats: { computers: 1.8, tablets: 1.6, audio: 1.3 } },
  { name: 'Independence Day sale', from: [8, 9], to: [8, 15], boost: 2.0, cut: 0.1, cats: { tv: 2.0, phones: 1.3 } },
  { name: 'Festive sale (Navratri)', from: [10, 1], to: [10, 10], boost: 2.4, cut: 0.12, cats: { phones: 1.5, tv: 1.6, smarthome: 1.4 } },
  { name: 'Diwali week', from: [11, 1], to: [11, 8], boost: 3.2, cut: 0.15, cats: { tv: 2.2, phones: 1.4, smarthome: 1.6, gaming: 1.4 } },
  { name: 'Black Friday', from: [11, 27], to: [11, 30], boost: 1.7, cut: 0.1, cats: { audio: 1.4, wearables: 1.5 } },
];
const md = (d) => (d.getMonth() + 1) * 100 + d.getDate();
function eventOn(ms) {
  const k = md(new Date(ms));
  return EVENTS.find((e) => {
    const a = e.from[0] * 100 + e.from[1];
    const b = e.to[0] * 100 + e.to[1];
    return a <= b ? k >= a && k <= b : k >= a || k <= b;
  });
}

// ───────────────────────── wipe ─────────────────────────
async function wipe(ownerUid) {
  console.log(DRY ? '\nWould wipe:' : '\nWiping…');
  const users = await db.collection('users').get();
  const others = users.docs.filter((d) => d.id !== ownerUid);
  const counts = {
    users: others.length,
    products: (await db.collection('products').count().get()).data().count,
    orders: (await db.collection('orders').count().get()).data().count,
  };
  const authUsers = (await auth.listUsers(1000)).users.filter((u) => u.uid !== ownerUid);
  console.log(`  users ${counts.users} (+ carts/wishlists), products ${counts.products} (+ reviews), orders ${counts.orders}, Auth accounts ${authUsers.length}`);
  if (DRY) return;
  const bw = db.bulkWriter();
  for (const d of others) await db.recursiveDelete(d.ref, bw);
  for (const sub of ['cart', 'wishlist']) await db.recursiveDelete(db.collection(`users/${ownerUid}/${sub}`), bw);
  await db.recursiveDelete(db.collection('products'), bw);
  await db.recursiveDelete(db.collection('orders'), bw);
  await bw.close();
  if (authUsers.length) await auth.deleteUsers(authUsers.map((u) => u.uid));
  console.log('  done');
}

// ───────────────────────── build the catalogue ─────────────────────────
const CAT_POP = { accessories: 2.4, audio: 2.2, power: 2.6, storage: 1.8, networking: 1.5, phones: 2, wearables: 1.4,
  smarthome: 1.5, gaming: 1.2, tablets: 1.1, computers: 1, tv: 1, home: 0.9, cameras: 0.6 };
const MARGIN = { accessories: [0.45, 0.62], power: [0.45, 0.62], storage: [0.6, 0.75], networking: [0.58, 0.72],
  phones: [0.82, 0.9], computers: [0.84, 0.92], tablets: [0.82, 0.9], tv: [0.76, 0.86], audio: [0.6, 0.75],
  wearables: [0.65, 0.78], smarthome: [0.62, 0.75], gaming: [0.8, 0.9], cameras: [0.8, 0.88], home: [0.7, 0.82] };
// Demo products: when they launched, popularity, quality.
const DEMO_TWEAKS = {
  'iPhone 15 Pro': { launchedDaysAgo: 330, pop: 1.4 },
  'Galaxy S24': { launchedDaysAgo: 300, pop: 1.3 },
  'Redmi Note 13 Pro': { launchedDaysAgo: 360, pop: 2.0 },
  'iPhone 12 Pro (Renewed)': { quality: 0.75 },
  'Airdopes 141 ANC': { pop: 2.4, quality: 0.6 },
  'GeForce RTX 4070 Super': { launchedDaysAgo: 290 },
  'Alpha 7 IV Body': { pop: 0.4 },
  'Phantom 4 Pro V2.0': { pop: 0.3 },
  'Core i7-14700K Processor': { pop: 0.8 },
  'Zeus Pro Gaming Headset': { quality: 0.7 },
  'Color Laser 178nw MFP': { pop: 0.7 },
};

function buildProducts() {
  const list = [];
  const add = (p, extra = {}) => {
    const t = { launchedDaysAgo: int(330, 420), pop: 1, quality: 1, ...DEMO_TWEAKS[p.name], ...p, ...extra };
    const { launchedDaysAgo, pop, quality, rating, reviewCount, sold, stock, ...data } = t;
    list.push({ data, launchedAt: NOW - launchedDaysAgo * DAY, pop, quality });
  };
  DEMO_PRODUCTS.forEach((p) => add(p));
  EXTRA_PRODUCTS.forEach((p) => add(p));
  const byName = new Map(list.map((p) => [p.data.name, p]));
  VARIANTS.forEach(([base, suffix, factor]) => {
    const b = byName.get(base);
    if (!b) throw new Error(`Variant base not found: ${base}`);
    const price = roundTo(b.data.price * factor, b.data.price > 1000 ? 100 : 10) - (b.data.price > 1000 ? 1 : 0);
    list.push({
      data: {
        ...b.data,
        name: `${b.data.name} (${suffix})`,
        price,
        mrp: Math.max(price, roundTo(b.data.mrp * factor, 100)),
        featured: false,
        specs: { ...b.data.specs, Variant: suffix },
      },
      launchedAt: Math.max(b.launchedAt, NOW - int(60, 380) * DAY),
      pop: b.pop * between(0.35, 0.7),
      quality: b.quality,
    });
  });
  const cats = new Set(CATEGORIES.map((c) => c.key));
  list.forEach((p, i) => {
    if (!cats.has(p.data.category)) throw new Error(`Unknown category ${p.data.category} (${p.data.name})`);
    p.id = `seed-p-${pad(i + 1, 3)}`;
    p.basePop = (CAT_POP[p.data.category] || 1) * Math.pow(p.data.price, -0.3) * p.pop * between(0.7, 1.3);
    const [lo, hi] = MARGIN[p.data.category];
    const renewed = /Renewed/.test(p.data.name);
    p.costPrice = roundTo(p.data.price * (renewed ? between(0.5, 0.65) : between(lo, hi)), 10);
    p.lowStockThreshold = p.data.price > 50000 ? 3 : ['accessories', 'power', 'storage', 'networking'].includes(p.data.category) ? 10 : 5;
    // Older products used to cost a bit more (price cuts after launch).
    p.oldPriceFactor = NOW - p.launchedAt > 200 * DAY && chance(0.4) ? between(1.04, 1.12) : 1;
  });
  return list;
}

// Selling price on a given day: launch price before ~200 days ago, sale cuts during events.
function priceAt(p, ms, ev) {
  let price = p.data.price;
  if (NOW - ms > 200 * DAY) price *= p.oldPriceFactor;
  if (ev && ev.cut) price *= 1 - ev.cut * (0.6 + ((p.id.charCodeAt(7) + p.id.charCodeAt(8)) % 7) / 10);
  return price > 1000 ? roundTo(price, 10) - 1 : Math.round(price);
}

// ───────────────────────── seed ─────────────────────────
async function seed(ownerUid, owner) {
  const ownerName = owner.name || 'Owner';
  const products = buildProducts();
  const writes = []; // { path, data }
  const add = (path, data) => writes.push({ path, data: { ...data, seed: true } });

  // ── Employees ──
  const staff = EMPLOYEES.map((e, i) => {
    const id = `seed-emp-${pad(i + 1, 2)}`;
    const email = e.email || `${e.name.split(' ')[0].toLowerCase()}@volt.example.com`;
    const from = NOW - e.joined * DAY;
    const to = e.left ? NOW - e.left * DAY : Infinity;
    add(`users/${id}`, {
      name: e.name,
      email,
      phone: `98${int(10000000, 99999999)}`,
      position: e.position,
      role: 'employee',
      active: !e.left,
      address: null,
      createdBy: ownerUid,
      createdAt: ts(from),
      ...(e.left ? { updatedAt: ts(to) } : {}),
    });
    return { ...e, id, email, from, to };
  });
  const ownerAsStaff = { name: ownerName, steps: ['confirm', 'pack', 'ship', 'deliver', 'cancel'], speed: 1.3, w: 0.4, from: 0, to: Infinity };
  const handler = (step, ms) => {
    const onShift = staff.filter((s) => s.from <= ms && ms < s.to);
    let pool = onShift.filter((s) => s.steps.includes(step));
    if (!pool.length) pool = onShift.filter((s) => s.backup?.includes(step)); // covers until a specialist is hired
    // Weekends: fewer people on shift, the owner helps more.
    const weekend = [0, 6].includes(new Date(ms).getDay());
    return weighted([...pool, ownerAsStaff], (s) => (s === ownerAsStaff ? (pool.length ? (weekend ? 0.8 : 0.12) : 5) : s.w));
  };

  // ── Customers ──
  const customers = [];
  const usedEmails = new Set([TEST_EMPLOYEE_EMAIL]);
  const catKeys = CATEGORIES.map((c) => c.key);
  for (let i = 0; i < 450; i++) {
    const test = i === 0;
    const first = test ? 'Aarav' : pick(FIRST);
    const last = test ? 'Sharma' : pick(LAST);
    const name = `${first} ${last}`;
    let email = test ? TEST_CUSTOMER_EMAIL : `${first}.${last}`.toLowerCase().replace(/[^a-z.]/g, '') + '@example.com';
    for (let n = 2; usedEmails.has(email); n++) email = email.replace(/\d*@/, `${n}@`);
    usedEmails.add(email);
    const place = test ? PLACES[0] : weighted(PLACES, (x) => x.w);
    const phone = `${pick([6, 7, 8, 9])}${int(100000000, 999999999)}`;
    // More sign-ups recently (growing store); some signed up before the year of orders.
    const ageDays = test ? 340 : Math.min(420, 420 * Math.pow(rand(), 1.35) + 1);
    const createdAt = NOW - ageDays * DAY;
    const seg = test ? 'regular' : weighted(['vip', 'regular', 'occasional', 'oneoff'], (s) => ({ vip: 5, regular: 25, occasional: 45, oneoff: 25 })[s]);
    const freq = { vip: between(6, 10), regular: between(1.5, 3), occasional: between(0.4, 1), oneoff: 0.12 }[seg] * (test ? 0.6 : 1);
    const address = {
      fullName: name,
      phone,
      line1: `${int(1, 450)}, ${pick(STREETS)}`,
      line2: pick(AREAS),
      city: place.city,
      state: place.state,
      pincode: String(place.pin + int(0, 98)),
    };
    const likes = new Set([pick(catKeys), pick(catKeys)]);
    const id = `seed-cust-${pad(i + 1, 3)}`;
    customers.push({ id, name, email, phone, address, place, createdAt, freq, likes, seg, test, orderCount: 0 });
    add(`users/${id}`, {
      name,
      email,
      phone,
      role: 'customer',
      active: true,
      address: chance(0.85) || test ? address : null,
      createdAt: ts(createdAt),
    });
  }

  // ── Order times: 365 days with growth, weekends, sale events, time-of-day peaks ──
  const TARGET = 2800;
  const days = [];
  for (let d = 364; d >= 0; d--) {
    const ms = NOW - d * DAY;
    const ev = eventOn(ms);
    const dow = new Date(ms).getDay();
    let w = (dow === 0 || dow === 6 ? 1.35 : 1) * (0.65 + (0.7 * (364 - d)) / 364);
    if (ev) w *= ev.boost;
    if (d > 150 && d < 165) w *= 0.6; // a quiet fortnight (monsoon floods hit deliveries)
    days.push({ d, w, ev });
  }
  const totalW = days.reduce((s, x) => s + x.w, 0);
  const HOURS = [[9, 1], [10, 2], [11, 3], [12, 4], [13, 4], [14, 3], [15, 3], [16, 3], [17, 3], [18, 4], [19, 6],
    [20, 8], [21, 9], [22, 7], [23, 4], [0, 2], [1, 1], [7, 1], [8, 1]];
  const orderTimes = [];
  let carry = 0;
  days.forEach(({ d, w }) => {
    const exact = (TARGET * w) / totalW + carry;
    const n = Math.round(exact);
    carry = exact - n;
    for (let k = 0; k < n; k++) {
      const day = new Date(NOW - d * DAY);
      const [h] = weighted(HOURS, (x) => x[1]);
      day.setHours(h, int(0, 59), int(0, 59), 0);
      let t = day.getTime();
      if (t > NOW - 5 * 60_000) t = NOW - between(5, 300) * 60_000;
      orderTimes.push(t);
    }
  });
  orderTimes.sort((a, b) => a - b);

  // ── Orders ──
  const usedNos = new Set();
  const orderNo = (ms) => {
    for (;;) {
      const no = 'VLT-' + ms.toString(36).toUpperCase().slice(-6) + int(10, 99);
      if (!usedNos.has(no)) return usedNos.add(no), no;
    }
  };
  const orders = [];
  const stats = { byStep: {} };
  orderTimes.forEach((t, i) => {
    const ev = eventOn(t);
    const eligible = customers.filter((c) => c.createdAt < t);
    const cust = weighted(eligible, (c) => c.freq / (c.seg === 'oneoff' && c.orderCount ? 20 : 1));
    cust.orderCount++;
    const live = products.filter((p) => p.launchedAt < t);
    const weightOf = (p) => p.basePop * (cust.likes.has(p.data.category) ? 3 : 1) * (ev?.cats?.[p.data.category] || 1);
    const lineCount = weighted([1, 2, 3, 4], (n) => ({ 1: 58, 2: 27, 3: 11, 4: 4 })[n]);
    const chosen = new Set();
    for (let g = 0; chosen.size < lineCount && g < 20; g++) chosen.add(weighted(live, weightOf));
    const items = [...chosen].map((p) => ({
      productId: p.id,
      name: p.data.name,
      brand: p.data.brand,
      category: p.data.category,
      image: p.data.images[0] || null,
      price: priceAt(p, t, ev),
      qty: p.data.price < 3000 ? weighted([1, 2, 3], (q) => ({ 1: 75, 2: 20, 3: 5 })[q]) : weighted([1, 2], (q) => ({ 1: 95, 2: 5 })[q]),
    }));
    const totals = priceBreakdown(items);
    const tier = cust.place.tier;
    const method = weighted(['upi', 'card', 'cod'], (m) =>
      m === 'cod' ? (totals.total > 50000 ? 0 : { 1: 14, 2: 26, 3: 38 }[tier]) : m === 'card' ? (totals.total > 40000 ? 55 : 25) : 52
    );
    const worstQuality = Math.min(...[...chosen].map((p) => p.quality));

    // Walk the flow: placed → confirmed → packed → shipped → delivered, stop at "now".
    // Sale rush / bad days; the last few days' orders are still in the team's queue.
    const ageDays = (NOW - t) / DAY;
    const backlog = (ev ? 1.7 : 1) * (chance(0.08) ? between(2, 4) : 1) * (ageDays < 9 ? between(2, 6) * (1.6 - ageDays / 15) : 1);
    const deliverHours = { 1: between(20, 60), 2: between(36, 96), 3: between(60, 150) }[tier];
    const flow = [
      ['confirmed', 'confirm', between(0.2, 6)],
      ['packed', 'pack', between(2, 20)],
      ['shipped', 'ship', between(4, 30)],
      ['delivered', 'deliver', deliverHours],
    ];
    const history = [{ status: 'placed', at: t, by: cust.name }];
    let at = t;
    const cancel = chance(0.045 + (method === 'cod' ? 0.06 : 0) + (1 - worstQuality) * 0.12);
    const cancelAfter = cancel ? weighted([0, 1, 2], (k) => [55, 30, 15][k]) : -1;
    for (let s = 0; s < flow.length; s++) {
      if (cancel && s === cancelAfter) break;
      const [status, step, hours] = flow[s];
      const who = handler(step, at);
      const next = at + hours * (who.speed || 1) * (s < 3 ? backlog : 1) * HOUR;
      if (next > NOW) break;
      at = next;
      history.push({ status, at, by: who.name });
    }
    let status = history[history.length - 1].status;
    let cancelReason;
    if (cancel && status !== 'shipped' && status !== 'delivered') {
      const cAt = at + between(0.3, 18) * HOUR;
      if (cAt < NOW - 60_000) {
        const byCustomer = status === 'placed' ? chance(0.75) : status === 'confirmed' ? chance(0.5) : false;
        const who = byCustomer ? { name: cust.name } : handler('cancel', cAt);
        history.push({ status: 'cancelled', at: cAt, by: who.name });
        status = 'cancelled';
        cancelReason = byCustomer ? pick(CUSTOMER_CANCEL) : pick(STAFF_CANCEL);
        at = cAt;
      }
    }
    history.slice(1).forEach((h) => (stats.byStep[h.by] = (stats.byStep[h.by] || 0) + 1));
    const id = `seed-order-${pad(i + 1, 5)}`;
    const order = {
      orderNo: orderNo(t),
      userId: cust.id,
      customer: { name: cust.name, email: cust.email, phone: cust.phone },
      items,
      itemCount: items.reduce((s, x) => s + x.qty, 0),
      ...totals,
      address: cust.address,
      payment: { method, status: method === 'cod' && status !== 'delivered' ? 'pending' : 'paid' },
      status,
      history: history.map((h) => ({ ...h, at: ts(h.at) })),
      ...(cancelReason ? { cancelReason } : {}),
      createdAt: ts(t),
      updatedAt: ts(at),
    };
    orders.push({ id, order, cust, chosen: [...chosen], deliveredAt: status === 'delivered' ? at : null });
    add(`orders/${id}`, order);
  });

  // ── Reviews: from customers who received the product; quality shifts the ratings ──
  const reviews = new Map();
  orders.filter((o) => o.deliveredAt).forEach((o) => {
    o.chosen.forEach((p) => {
      const key = `${p.id}/${o.cust.id}`;
      if (reviews.has(key) || !chance(o.cust.test ? 0.6 : 0.3)) return;
      const q = p.quality;
      const rating = weighted([5, 4, 3, 2, 1], (r) =>
        ({ 5: 46 * q * q, 4: 32 * q, 3: 12, 2: 6 / q, 1: 4 / (q * q) })[r]
      );
      const createdAt = Math.min(o.deliveredAt + between(6, 400) * HOUR, NOW - 60_000);
      reviews.set(key, { p, cust: o.cust, rating, createdAt });
    });
  });
  reviews.forEach((r) =>
    add(`products/${r.p.id}/reviews/${r.cust.id}`, {
      rating: r.rating,
      text: pick(REVIEW_TEXT[r.rating]),
      userName: r.cust.name,
      createdAt: ts(r.createdAt),
    })
  );

  // ── Carts (some abandoned long ago) and wishlists ──
  const cartOwners = customers.filter((c) => c.test || chance(0.2));
  let cartLines = 0;
  cartOwners.forEach((c) => {
    const n = c.test ? 2 : weighted([1, 2, 3], (k) => [60, 30, 10][k - 1]);
    const set = new Set();
    for (let g = 0; set.size < n && g < 20; g++) set.add(weighted(products, (p) => p.basePop * (c.likes.has(p.data.category) ? 3 : 1)));
    set.forEach((p) => {
      cartLines++;
      add(`users/${c.id}/cart/${p.id}`, {
        productId: p.id,
        name: p.data.name,
        brand: p.data.brand,
        image: p.data.images[0] || null,
        price: p.data.price,
        qty: p.data.price < 3000 && chance(0.3) ? 2 : 1,
        addedAt: ts(NOW - Math.pow(rand(), 2) * 60 * DAY),
      });
    });
  });
  let wishLines = 0;
  customers.filter((c) => c.test || chance(0.5)).forEach((c) => {
    const n = int(1, 6);
    const set = new Set();
    for (let g = 0; set.size < n && g < 30; g++) set.add(weighted(products, (p) => Math.pow(p.data.price, 0.2) * (c.likes.has(p.data.category) ? 4 : 1)));
    set.forEach((p) => {
      wishLines++;
      add(`users/${c.id}/wishlist/${p.id}`, { productId: p.id, addedAt: ts(NOW - between(0, 200) * DAY) });
    });
  });

  // ── Product totals and stock ──
  const sold = new Map();
  const recent = new Map(); // units in the last 30 days
  orders.forEach(({ order }) => {
    if (order.status === 'cancelled') return;
    order.items.forEach((it) => {
      sold.set(it.productId, (sold.get(it.productId) || 0) + it.qty);
      if (NOW - order.createdAt.toMillis() < 30 * DAY) recent.set(it.productId, (recent.get(it.productId) || 0) + it.qty);
    });
  });
  const reviewStats = new Map();
  reviews.forEach((r) => {
    const s = reviewStats.get(r.p.id) || { n: 0, sum: 0 };
    s.n++;
    s.sum += r.rating;
    reviewStats.set(r.p.id, s);
  });
  // Sold out: some fast sellers. Low: around the reorder level. Dead stock: slow sellers with a lot on hand.
  const byRecent = [...products].sort((a, b) => (recent.get(b.id) || 0) - (recent.get(a.id) || 0));
  const soldOut = new Set(byRecent.filter((_, i) => i % 3 === 1).slice(0, 7).map((p) => p.id));
  const low = new Set(byRecent.slice(5, 60).filter(() => chance(0.25)).map((p) => p.id));
  const dead = new Set(byRecent.slice(-30).filter(() => chance(0.5)).map((p) => p.id));
  products.forEach((p) => {
    let stock;
    if (soldOut.has(p.id)) stock = 0;
    else if (low.has(p.id)) stock = int(1, p.lowStockThreshold);
    else if (dead.has(p.id)) stock = int(25, p.data.price > 50000 ? 40 : 120);
    else stock = Math.round((recent.get(p.id) || 1) * between(1, 2.5)) + int(4, 15);
    const st = reviewStats.get(p.id);
    add(`products/${p.id}`, {
      ...p.data,
      stock,
      sold: sold.get(p.id) || 0,
      rating: st ? Math.round((st.sum / st.n) * 10) / 10 : 0,
      reviewCount: st ? st.n : 0,
      costPrice: p.costPrice,
      lowStockThreshold: p.lowStockThreshold,
      createdAt: ts(p.launchedAt),
      updatedAt: ts(NOW - between(0, 20) * DAY),
    });
  });

  // ── Summary ──
  const count = (s) => orders.filter((o) => o.order.status === s).length;
  const revenue = orders.filter((o) => o.order.status !== 'cancelled').reduce((s, o) => s + o.order.total, 0);
  const test = customers[0];
  console.log(DRY ? '\nWould create:' : '\nCreating:');
  console.log(`  products ${products.length} in ${new Set(products.map((p) => p.data.category)).size} categories (${soldOut.size} sold out, ${low.size} low, ${dead.size} overstocked)`);
  console.log(`  customers ${customers.length} (${customers.filter((c) => !c.orderCount).length} never ordered) · employees ${staff.length} (${staff.filter((s) => s.left).length} have left)`);
  console.log(`  orders ${orders.length}: ` + ['placed', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'].map((s) => `${s} ${count(s)}`).join(', '));
  console.log(`  revenue (not cancelled) ₹${revenue.toLocaleString('en-IN')}`);
  console.log(`  reviews ${reviews.size} · cart lines ${cartLines} (${cartOwners.length} carts) · wishlist lines ${wishLines}`);
  console.log(`  steps done by: ` + Object.entries(stats.byStep).filter(([n]) => !customers.some((c) => c.name === n)).sort((a, b) => b[1] - a[1]).map(([n, k]) => `${n} ${k}`).join(', '));
  console.log(`  test customer ${test.name}: ${test.orderCount} orders`);
  console.log(`  Firestore writes: ${writes.length}`);
  if (DRY) return;

  // ── Write ──
  console.log('\nWriting…');
  const bw = db.bulkWriter();
  let done = 0;
  bw.onWriteResult(() => {
    if (++done % 500 === 0 || done === writes.length) process.stdout.write(`\r  ${done}/${writes.length}`);
  });
  writes.forEach((w) => bw.set(db.doc(w.path), w.data));
  await db.doc('config/store').set({ aiForEmployees: true }, { merge: true });
  await bw.close();
  console.log('');

  // ── Logins: owner, every employee, the test customer ──
  console.log('Creating logins…');
  await auth.updateUser(ownerUid, { password: TEST_PASSWORD });
  for (const s of staff) {
    await auth.createUser({ uid: s.id, email: s.email, password: TEST_PASSWORD, displayName: s.name, disabled: !!s.left });
  }
  await auth.createUser({ uid: test.id, email: test.email, password: TEST_PASSWORD, displayName: test.name });
  console.log(`\nDone. Test logins (password ${TEST_PASSWORD}):`);
  console.log(`  owner     ${owner.email}`);
  console.log(`  employee  ${TEST_EMPLOYEE_EMAIL}  (${staff[0].name}, ${staff[0].position}; every employee has a login: <first name>@volt.example.com)`);
  console.log(`  customer  ${test.email}  (${test.name})`);
}

// ───────────────────────── main ─────────────────────────
const cfg = await db.doc('config/store').get();
if (!cfg.exists || !cfg.data().ownerUid) {
  console.error('No store owner yet. Open the app, set up the owner account ("First time here?"), then run this again.');
  process.exit(1);
}
const ownerUid = cfg.data().ownerUid;
const owner = (await db.doc(`users/${ownerUid}`).get()).data() || {};
await wipe(ownerUid);
if (!CLEAR) await seed(ownerUid, owner);
process.exit(0);
