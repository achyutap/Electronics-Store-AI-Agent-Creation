import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { useTheme } from '../context/ThemeContext';
import { StaffDataContext } from '../context/StaffData';
import { logout, subscribeAllOrders, subscribeStoreConfig } from '../lib/api';
import TabBar from '../components/TabBar';
import AccountScreen from '../components/AccountScreen';
import { Button, Loader, Txt } from '../components/ui';

import Login from '../screens/auth/login';
import Register from '../screens/auth/register';
import Forgot from '../screens/auth/forgot';
import OwnerSetup from '../screens/auth/owner-setup';
import Home from '../screens/customer/home';
import Shop from '../screens/customer/shop';
import Cart from '../screens/customer/cart';
import MyOrders from '../screens/customer/orders';
import Dashboard from '../screens/staff/dashboard';
import StaffOrders from '../screens/staff/orders';
import Inventory from '../screens/staff/inventory';
import Team from '../screens/staff/team';
import Assistant from '../screens/staff/assistant';
import AssistantHistory from '../screens/assistant-history';
import ProductDetail from '../screens/product/ProductDetail';
import OrderDetail from '../screens/order/OrderDetail';
import Checkout from '../screens/checkout';
import OrderSuccess from '../screens/order-success';
import Wishlist from '../screens/wishlist';
import EditProfile from '../screens/edit-profile';
import Appearance from '../screens/appearance';
import ProductForm from '../screens/product-form';
import NewEmployee from '../screens/new-employee';

const Stack = createNativeStackNavigator();
const Tabs = createBottomTabNavigator();

const renderTabBar = (props: any) => <TabBar {...props} />;

function CustomerTabs() {
  const { cartCount } = useStore();
  const { c } = useTheme();
  return (
    <Tabs.Navigator id={undefined} tabBar={renderTabBar} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.bg } }}>
      <Tabs.Screen name="home" component={Home} options={{ title: 'Home', tabBarIconName: 'home' } as any} />
      <Tabs.Screen name="shop" component={Shop} options={{ title: 'Shop', tabBarIconName: 'search' } as any} />
      <Tabs.Screen
        name="cart"
        component={Cart}
        options={{ title: 'Cart', tabBarIconName: 'shopping-bag', tabBarBadge: cartCount || undefined } as any}
      />
      <Tabs.Screen name="orders" component={MyOrders} options={{ title: 'Orders', tabBarIconName: 'package' } as any} />
      <Tabs.Screen name="account" component={AccountScreen} options={{ title: 'Account', tabBarIconName: 'user' } as any} />
    </Tabs.Navigator>
  );
}

function StaffTabs() {
  const { role } = useAuth();
  const { c } = useTheme();
  const [orders, setOrders] = useState<any[] | null>(null);

  const [storeConfig, setStoreConfig] = useState<any>(null);

  // One live orders subscription shared by every staff tab.
  useEffect(() => subscribeAllOrders(setOrders, () => setOrders([])), []);
  // Store config decides whether employees may use the Assistant (owner always can).
  useEffect(() => subscribeStoreConfig(setStoreConfig, () => setStoreConfig(null)), []);
  const assistantEnabled = role === 'owner' || storeConfig?.aiForEmployees === true;

  const pending = orders ? orders.filter((o) => o.status === 'placed').length : 0;

  return (
    <StaffDataContext.Provider value={{ orders, storeConfig, assistantEnabled }}>
      <Tabs.Navigator id={undefined} tabBar={renderTabBar} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.bg } }}>
        <Tabs.Screen name="dashboard" component={Dashboard} options={{ title: 'Overview', tabBarIconName: 'grid' } as any} />
        <Tabs.Screen
          name="orders"
          component={StaffOrders}
          options={{ title: 'Orders', tabBarIconName: 'package', tabBarBadge: pending || undefined } as any}
        />
        <Tabs.Screen name="inventory" component={Inventory} options={{ title: 'Inventory', tabBarIconName: 'layers' } as any} />
        {assistantEnabled && (
          <Tabs.Screen
            name="assistant"
            component={Assistant}
            options={{ title: 'Assistant', tabBarIconName: 'sparkles', tabBarHideOnKeyboard: true } as any}
          />
        )}
        {role === 'owner' && (
          <Tabs.Screen name="team" component={Team} options={{ title: 'Team', tabBarIconName: 'users' } as any} />
        )}
        <Tabs.Screen name="account" component={AccountScreen} options={{ title: 'Account', tabBarIconName: 'user' } as any} />
      </Tabs.Navigator>
    </StaffDataContext.Provider>
  );
}

/** Shown for the moment between sign-up and the profile document arriving. */
function ProfilePending() {
  const { c } = useTheme();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 7000);
    return () => clearTimeout(t);
  }, []);
  if (!slow) return <Loader label="Setting up your account…" />;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, justifyContent: 'center', padding: 32, gap: 12 }}>
      <Txt variant="h2" center>
        We couldn't load your profile
      </Txt>
      <Txt muted center>
        Your login exists but has no store profile. Check your Firestore rules are published, then sign in again.
      </Txt>
      <Button title="Sign out" variant="outline" onPress={logout} style={{ marginTop: 12 }} />
    </View>
  );
}

/**
 * Auth flow: which screens exist depends on who is signed in, so a customer can
 * never navigate into staff screens and vice versa.
 */
export default function RootNavigator() {
  const { user, profile, role, initializing } = useAuth();
  const { c } = useTheme();

  if (initializing) return <Loader />;
  if (user && !profile) return <ProfilePending />;

  const isStaff = role === 'owner' || role === 'employee';

  return (
    <Stack.Navigator
      id={undefined}
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: 'slide_from_right' }}
    >
      {!user ? (
        <Stack.Group screenOptions={{ animation: 'fade' }}>
          <Stack.Screen name="Login" component={Login} />
          <Stack.Screen name="Register" component={Register} options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="Forgot" component={Forgot} options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="OwnerSetup" component={OwnerSetup} options={{ animation: 'slide_from_right' }} />
        </Stack.Group>
      ) : isStaff ? (
        <>
          <Stack.Screen name="StaffTabs" component={StaffTabs} />
          <Stack.Screen name="ProductForm" component={ProductForm} />
          {role === 'owner' && <Stack.Screen name="NewEmployee" component={NewEmployee} />}
          <Stack.Screen name="AssistantHistory" component={AssistantHistory} />
        </>
      ) : (
        <>
          <Stack.Screen name="CustomerTabs" component={CustomerTabs} />
          <Stack.Screen name="Checkout" component={Checkout} />
          <Stack.Screen name="OrderSuccess" component={OrderSuccess} options={{ animation: 'fade', gestureEnabled: false }} />
          <Stack.Screen name="Wishlist" component={Wishlist} />
        </>
      )}
      {!!user && (
        <Stack.Group>
          <Stack.Screen name="Product" component={ProductDetail} />
          <Stack.Screen name="Order" component={OrderDetail} />
          <Stack.Screen name="EditProfile" component={EditProfile} />
          <Stack.Screen name="Appearance" component={Appearance} options={{ animation: 'slide_from_bottom' }} />
        </Stack.Group>
      )}
    </Stack.Navigator>
  );
}
