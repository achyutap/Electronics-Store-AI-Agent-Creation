# Volt — Electronics Store (React Native + Firebase)

A full e-commerce app for an electronics shop, built with **React Native CLI** (no Expo), **TypeScript**,
**React Navigation**, and **React Native Firebase** (Authentication and Cloud Firestore). It has three kinds of user (customer, employee
and owner) and three colour themes. Each theme has a light and a dark mode.

---

## Features

### Customer
- Register, log in, reset a forgotten password, edit your profile and save an address
- Home page with banners, categories, featured products, best deals and new arrivals
- Shop page with search, category filters, an "in stock only" switch and sorting by popularity, newest, price or discount
- Product page with an image gallery, specs table, stock status and star ratings with written reviews
- Wishlist and a live cart (prices and stock come from Firestore in real time)
- Checkout with address checks and UPI, card or cash on delivery (the payment step is **simulated**)
- Orders are placed **in one Firestore transaction**: stock is checked and reduced in the same step
- Order tracking timeline (Placed → Confirmed → Packed → Shipped → Delivered). You can cancel before packing, and the stock goes back on the shelf.

### Employee
- Overview of new orders, orders in progress, today's orders and low stock
- Live order queue with status filters and search. Move orders to the next status or cancel them.
- Inventory: search, low-stock and out-of-stock filters, quick +/- stock buttons, add or edit products
- An employee the owner has deactivated is signed out straight away

### Owner (everything an employee can do, plus)
- Revenue, order count, average order value and customer count
- Bar chart of revenue over the last 7 days (tap a bar to see its value) and a list of top sellers
- **Team**: create employee logins, see how many order updates each person has made, and deactivate or reactivate staff
- Delete products
- One tap loads the **36-product demo catalogue** with real photos

### UI
- Three palettes: **Monochrome**, **Satin Slate** and **Sandstone**, each in Light, Dark or Auto (follows the system). The choice is saved on the device.
- System font, Lucide icons, hairline borders, a custom tab bar and toasts

---

## Tech
| | |
|---|---|
| App | React Native 0.89 (CLI), React 19, TypeScript |
| Navigation | React Navigation 7 (native stack + bottom tabs) |
| Backend | `@react-native-firebase/app`, `/auth`, `/firestore` (configured by `google-services.json`) |
| Icons | `lucide-react-native` + `react-native-svg` |
| Images | Photos hot-linked from Unsplash for the demo |
| Storage | AsyncStorage (keeps the login and theme choice) |

---

## Setup (about 15 minutes)

You need the normal React Native Android setup: Node 20+, JDK 17+, Android Studio with an SDK and an emulator (or a phone with USB debugging).
See <https://reactnative.dev/docs/set-up-your-environment>.

### 1. Create the Firebase project
1. Go to <https://console.firebase.google.com>, click **Add project** and give it any name.
2. **Build → Authentication → Get started → Sign-in method → Email/Password → Enable.**
3. **Build → Firestore Database → Create database.** Pick a location and start in **production mode**.
4. **Firestore → Rules:** replace everything with the contents of [`firestore.rules`](firestore.rules), then click **Publish**.
5. **Project settings (gear icon) → General → Your apps → Android:** register an app with the package name
   **`com.volt.store`**, then download **`google-services.json`**.

### 2. Add the config file
Put the downloaded file at:
```
android/app/google-services.json
```
That's the only config needed. The Google Services Gradle plugin reads it at build time.

### 3. Run it
```bash
npm install
npm start            # terminal 1 – Metro bundler
npm run android      # terminal 2 – builds and installs the app on the emulator/phone
```

### 4. First run walkthrough
1. On the sign-in screen, tap **"First time here? Set up the store owner account"** and create the owner.
   This only works once. The first owner claims the store.
2. On the Overview tab, tap **Load demo catalogue**. This adds 36 products with photos.
3. Open **Team → Add employee** and create a staff login. Write down the temporary password.
4. Sign out, then **Create an account** as a customer. Shop, add to cart and check out.
5. Sign in as the employee (or the owner). The order appears straight away under **Orders → Placed**. Move it through each status.
6. Sign back in as the customer. Under **Orders** the timeline shows each step.

---

## Database design (Firestore)

```
config/store                     { storeName, ownerUid, createdAt }

users/{uid}                      { name, email, phone, role: "customer" | "employee" | "owner",
                                   active, position?, address{fullName, phone, line1, line2,
                                   city, state, pincode}, createdBy?, createdAt }
  ├─ cart/{productId}            { productId, name, brand, image, price, qty, addedAt }
  └─ wishlist/{productId}        { productId, addedAt }

products/{productId}             { name, brand, category, price, mrp, stock, sold, images[],
                                   description, specs{}, rating, reviewCount, featured,
                                   createdAt, updatedAt }
  └─ reviews/{uid}               { rating 1-5, text, userName, createdAt }   // one per user

orders/{orderId}                 { orderNo, userId, customer{name,email,phone}, items[{productId,
                                   name, brand, image, price, qty}], itemCount, subtotal, shipping,
                                   tax, total, address{}, payment{method, status}, status,
                                   history[{status, at, by}], cancelReason?, createdAt, updatedAt }
```

Design notes
- **Order items are copied into the order** (name, price and image), so later price changes or deleted products don't change old orders.
- **The cart lives in Firestore** under the user, so it follows the user across devices. The app always shows the live product price and stock.
- **Stock is updated in transactions** when an order is placed or cancelled, so two buyers can't both get the last unit.
- **Employee accounts** are created on a second Firebase app instance, so the owner isn't signed out. See `createUserOnSecondaryApp` in `src/lib/firebase.ts`.
- No composite indexes are needed. Customer order lists are sorted on the device.

### Who can do what (enforced by `firestore.rules`)
| Action | Customer | Employee | Owner |
|---|:-:|:-:|:-:|
| Browse products and reviews | ✓ | ✓ | ✓ |
| Cart, wishlist, checkout, reviews | ✓ | | |
| See own orders and cancel before packing | ✓ | | |
| See all orders and change status | | ✓ | ✓ |
| Add and edit products, change stock | | ✓ | ✓ |
| Delete products | | | ✓ |
| See revenue analytics | | | ✓ |
| Create, deactivate and reactivate employees | | | ✓ |
| Change own role | ✗ | ✗ | ✗ |

---

## Project structure
```
App.tsx                     providers + NavigationContainer
index.js                    registers the app
android/                    native Android project (google-services.json goes in android/app/)
src/
  navigation/
    RootNavigator.tsx       stacks and tabs, chosen by who is signed in (customer / staff / logged out)
    router.tsx              small path-based helper (router.push('/product/id'), etc.)
  screens/
    auth/                   login, register, forgot, owner-setup
    customer/               tabs: home, shop, cart, orders
    staff/                  tabs: dashboard, orders, inventory, team (owner only)
    product/ProductDetail   product details + reviews
    order/OrderDetail       order tracking / staff order actions
    checkout, order-success, wishlist, edit-profile, product-form, new-employee, appearance
  components/               UI kit (ui.tsx), ProductCard, OrderCard, BarChart, TabBar, Icon, Img…
  context/                  Auth, Theme, Store (products/cart/wishlist), Toast, StaffData
  lib/                      firebase.ts, api.ts (all Firestore calls), catalog.ts (seed data), format.ts
  theme/palettes.ts         the three palettes × light/dark
firestore.rules
```

## Optional: run with no cloud project (Firebase Emulator)
For an offline demo, start the [Firebase Emulator Suite](https://firebase.google.com/docs/emulator-suite):
```bash
firebase emulators:start --only auth,firestore --project demo-volt
```
(with `firestore.rules` next to `firebase.json`), then set `USE_EMULATOR = true` in `src/lib/firebase.ts`.
The app reaches your PC through `10.0.2.2`, which is the Android emulator's alias for localhost.
A `google-services.json` file is still needed for the build. Any project's file with package `com.volt.store` works.

## Troubleshooting
- **Product photos stay blank on the emulator:** the emulator has no internet. Cold-boot it, or start it with
  `emulator -avd <name> -dns-server 8.8.8.8`.
- **`File google-services.json is missing`:** step 2 above. The package name must be exactly `com.volt.store`.

## Notes and limits
- Payments are simulated on purpose. No payment gateway is connected.
- Product photos are hot-linked from Unsplash and are only meant for this demo.
- Product images are added as URLs. Firebase Storage uploads are not included, so the app works on the free Spark plan.
