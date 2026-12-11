import { FlatList, View } from 'react-native';
import { router } from '../navigation/router';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import { addToCart, toggleWishlist } from '../lib/api';
import { ProductRow } from '../components/ProductCard';
import { Button, Divider, EmptyState, IconButton, Screen, TopBar } from '../components/ui';

const WishSeparator = () => <Divider style={{ marginVertical: 14 }} />;

export default function Wishlist() {
  const { user } = useAuth();
  const { wishlist, byId } = useStore();
  const toast = useToast();
  const items = wishlist.map((id) => byId[id]).filter(Boolean);

  return (
    <Screen>
      <TopBar title="Wishlist" subtitle={`${items.length} saved`} />
      <FlatList
        data={items}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ padding: 20, width: '100%', maxWidth: 760, alignSelf: 'center' }}
        ItemSeparatorComponent={WishSeparator}
        renderItem={({ item }) => (
          <ProductRow
            product={item}
            right={
              <View style={{ alignItems: 'flex-end', gap: 6 }}>
                <IconButton icon="x" size={30} iconSize={16} onPress={() => toggleWishlist(user.uid, item.id, false)} />
                <Button
                  title={item.stock > 0 ? 'Add' : 'Sold out'}
                  icon={item.stock > 0 ? 'shopping-bag' : undefined}
                  size="sm"
                  full={false}
                  disabled={item.stock <= 0}
                  onPress={async () => {
                    try {
                      await addToCart(user.uid, item, 1);
                      toast('Added to cart');
                    } catch (e) {
                      toast(e.message, 'error');
                    }
                  }}
                />
              </View>
            }
          />
        )}
        ListEmptyComponent={
          <EmptyState icon="heart" title="No saved items" message="Tap the heart on any product to save it for later." action="Explore products" onAction={() => router.push('/customer/shop')} />
        }
      />
    </Screen>
  );
}
