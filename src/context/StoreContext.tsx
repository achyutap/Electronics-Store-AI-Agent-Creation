import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { db } from '../lib/firebase';
import { subscribeProducts, subscribeCart, subscribeWishlist } from '../lib/api';
import { useAuth } from './AuthContext';

const StoreContext = createContext(null);
const EMPTY = [];

export function StoreProvider({ children }: any) {
  const { user, role } = useAuth();
  const [products, setProducts] = useState([]);
  const [productsLoading, setProductsLoading] = useState(!!db);
  // cart & wishlist are tagged with the uid they were loaded for
  const [cartState, setCartState] = useState({ uid: null, items: EMPTY });
  const [wishState, setWishState] = useState({ uid: null, ids: EMPTY });

  useEffect(() => {
    if (!db) return;
    return subscribeProducts(
      (list) => {
        setProducts(list);
        setProductsLoading(false);
      },
      () => setProductsLoading(false)
    );
  }, []);

  const customerUid = user && role === 'customer' ? user.uid : null;
  useEffect(() => {
    if (!customerUid) return;
    const a = subscribeCart(customerUid, (items) => setCartState({ uid: customerUid, items }), () => {});
    const b = subscribeWishlist(customerUid, (ids) => setWishState({ uid: customerUid, ids }), () => {});
    return () => {
      a();
      b();
    };
  }, [customerUid]);

  const cart = customerUid && cartState.uid === customerUid ? cartState.items : EMPTY;
  const wishlist = customerUid && wishState.uid === customerUid ? wishState.ids : EMPTY;

  const value = useMemo(() => {
    const byId = Object.fromEntries(products.map((p) => [p.id, p]));
    // Merge live product data into cart lines so price/stock are always current.
    const cartLines = cart.map((line) => {
      const p = byId[line.productId];
      return {
        ...line,
        price: p?.price ?? line.price,
        stock: p?.stock ?? 0,
        image: p?.images?.[0] ?? line.image,
        available: !!p && p.stock > 0,
      };
    });
    return {
      products,
      productsLoading,
      byId,
      cart: cartLines,
      cartCount: cartLines.reduce((s, l) => s + l.qty, 0),
      wishlist,
      isWished: (id) => wishlist.includes(id),
    };
  }, [products, productsLoading, cart, wishlist]);

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export const useStore = () => useContext(StoreContext);
