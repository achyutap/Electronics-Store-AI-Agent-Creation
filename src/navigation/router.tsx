import { useEffect } from 'react';
import { CommonActions, StackActions, createNavigationContainerRef, useRoute } from '@react-navigation/native';

/**
 * Small path-based helper on top of React Navigation, so screens can say
 * router.push('/product/abc') or router.push({ pathname: '/customer/shop', params }).
 */
export const navRef = createNavigationContainerRef<any>();

type Href = string | { pathname: string; params?: Record<string, any> };
type Target = { name: string; params?: Record<string, any>; tab?: boolean; root?: boolean };

const SCREENS: Record<string, string> = {
  '/login': 'Login',
  '/register': 'Register',
  '/forgot': 'Forgot',
  '/owner-setup': 'OwnerSetup',
  '/checkout': 'Checkout',
  '/order-success': 'OrderSuccess',
  '/wishlist': 'Wishlist',
  '/edit-profile': 'EditProfile',
  '/appearance': 'Appearance',
  '/product-form': 'ProductForm',
  '/new-employee': 'NewEmployee',
  '/assistant-history': 'AssistantHistory',
};

function resolve(href: Href): Target {
  const pathname = typeof href === 'string' ? href : href.pathname;
  const params = typeof href === 'string' ? undefined : href.params;
  if (pathname === '/') return { name: '', root: true };
  let m = pathname.match(/^\/product\/(.+)$/);
  if (m) return { name: 'Product', params: { id: m[1], ...params } };
  m = pathname.match(/^\/order\/(.+)$/);
  if (m) return { name: 'Order', params: { id: m[1], ...params } };
  m = pathname.match(/^\/(customer|staff)\/([a-z-]+)$/);
  if (m) {
    return {
      name: m[1] === 'customer' ? 'CustomerTabs' : 'StaffTabs',
      params: { screen: m[2], params },
      tab: true,
    };
  }
  return { name: SCREENS[pathname] || pathname, params };
}

/** Is this route registered in the root stack right now? (Screens differ per role.) */
function exists(name: string) {
  const state = navRef.getRootState();
  return !!state && state.routeNames.includes(name);
}

function run(fn: () => void) {
  if (!navRef.isReady()) return;
  try {
    fn();
  } catch (e) {
    // The target may not exist for the current role (e.g. after sign-out) – ignore.
    if (__DEV__) console.warn('[router]', e);
  }
}

function popToTop() {
  const state = navRef.getRootState();
  if (state && state.index > 0) navRef.dispatch(StackActions.popToTop());
}

export const router = {
  push(href: Href) {
    const t = resolve(href);
    run(() => {
      if (t.root) return popToTop();
      if (!exists(t.name)) return;
      if (t.tab) return navRef.navigate(t.name, t.params);
      navRef.dispatch(StackActions.push(t.name, t.params));
    });
  },
  replace(href: Href) {
    const t = resolve(href);
    run(() => {
      if (t.root) return popToTop();
      if (!exists(t.name)) return;
      if (t.tab) {
        popToTop();
        return navRef.navigate(t.name, t.params);
      }
      navRef.dispatch(StackActions.replace(t.name, t.params));
    });
  },
  back() {
    run(() => navRef.canGoBack() && navRef.dispatch(CommonActions.goBack()));
  },
  canGoBack() {
    return navRef.isReady() && navRef.canGoBack();
  },
};

/** Route params of the current screen. */
export function useLocalSearchParams<T = Record<string, any>>(): T {
  const route = useRoute();
  return ((route.params as T) || ({} as T)) as T;
}

/** Declarative redirect used by screens' guards. */
export function Redirect({ href }: { href: Href }) {
  useEffect(() => {
    router.replace(href);
  }, [href]);
  return null;
}
