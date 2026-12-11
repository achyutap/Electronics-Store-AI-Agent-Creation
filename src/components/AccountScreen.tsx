import { Alert, ScrollView, View } from 'react-native';
import { router } from '../navigation/router';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { logout } from '../lib/api';
import { dateShort } from '../lib/format';
import ThemePicker from './ThemePicker';
import { Avatar, Card, ListRow, Screen, Tag, Txt } from './ui';

const ROLE_LABEL = { customer: 'Customer', employee: 'Employee', owner: 'Owner' };

export function confirm(title, message, onOk, okLabel = 'OK') {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: okLabel, style: 'destructive', onPress: onOk },
  ]);
}

export default function AccountScreen() {
  const { c } = useTheme();
  const { profile } = useAuth();
  const { wishlist } = useStore();
  if (!profile) return null;
  const isCustomer = profile.role === 'customer';

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40, width: '100%', maxWidth: 760, alignSelf: 'center' }}>
        <Txt variant="h1" style={{ marginBottom: 18 }}>
          Account
        </Txt>

        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }} onPress={() => router.push('/edit-profile')}>
          <Avatar name={profile.name} size={56} />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt variant="h3" numberOfLines={1}>
              {profile.name}
            </Txt>
            <Txt variant="small" muted numberOfLines={1}>
              {profile.email}
            </Txt>
            <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
              <Tag label={ROLE_LABEL[profile.role]} tone={profile.role === 'customer' ? 'neutral' : 'accent'} />
              {!!profile.position && profile.role !== 'customer' && <Tag label={profile.position} />}
            </View>
          </View>
        </Card>

        <Txt variant="overline" muted style={{ marginTop: 28, marginBottom: 12 }}>
          Appearance
        </Txt>
        <ThemePicker />

        <Txt variant="overline" muted style={{ marginTop: 28, marginBottom: 4 }}>
          {isCustomer ? 'Shopping' : 'Profile'}
        </Txt>
        <View>
          <ListRow icon="user" label="Edit profile" onPress={() => router.push('/edit-profile')} />
          {isCustomer && (
            <>
              <ListRow
                icon="map-pin"
                label="Delivery address"
                value={profile.address ? profile.address.city : 'Not set'}
                onPress={() => router.push('/edit-profile')}
              />
              <ListRow icon="heart" label="Wishlist" value={wishlist.length ? String(wishlist.length) : ''} onPress={() => router.push('/wishlist')} />
              <ListRow icon="package" label="My orders" onPress={() => router.push('/customer/orders')} />
            </>
          )}
          <ListRow icon="calendar" label="Member since" value={dateShort(profile.createdAt)} last />
        </View>

        <Txt variant="overline" muted style={{ marginTop: 28, marginBottom: 4 }}>
          Session
        </Txt>
        <ListRow
          icon="log-out"
          label="Sign out"
          danger
          last
          onPress={() => confirm('Sign out?', 'You will need to sign in again to continue.', async () => {
            await logout();
            router.replace('/login');
          }, 'Sign out')}
        />

        <Txt variant="caption" muted center style={{ marginTop: 32, color: c.muted }}>
          Volt Electronics · demo build
        </Txt>
      </ScrollView>
    </Screen>
  );
}
