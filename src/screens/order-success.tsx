import { useEffect, useState } from 'react';
import { Animated, View } from 'react-native';
import { router, useLocalSearchParams } from '../navigation/router';
import { Feather } from '../components/Icon';
import { useTheme } from '../context/ThemeContext';
import { Button, Screen, Txt } from '../components/ui';

export default function OrderSuccess() {
  const { id, orderNo } = useLocalSearchParams();
  const { c } = useTheme();
  const [scale] = useState(() => new Animated.Value(0.4));
  const [fade] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, friction: 5, useNativeDriver: true }),
      Animated.timing(fade, { toValue: 1, duration: 400, delay: 150, useNativeDriver: true }),
    ]).start();
  }, [scale, fade]);

  return (
    <Screen edges={['top', 'bottom']} padded>
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', maxWidth: 480, width: '100%', alignSelf: 'center' }}>
        <Animated.View style={{ transform: [{ scale }], width: 96, height: 96, borderRadius: 48, backgroundColor: c.text, alignItems: 'center', justifyContent: 'center' }}>
          <Feather name="check" size={44} color={c.bg} />
        </Animated.View>
        <Animated.View style={{ opacity: fade, alignItems: 'center', marginTop: 28 }}>
          <Txt variant="overline" muted>
            Order placed
          </Txt>
          <Txt variant="display" center style={{ marginTop: 8 }}>
            Thank you!
          </Txt>
          <Txt muted center style={{ marginTop: 10 }}>
            Your order <Txt weight="semibold">{orderNo}</Txt> has been received. We{"'"}ll notify you as it moves along.
          </Txt>
        </Animated.View>
      </View>
      <View style={{ gap: 10, paddingBottom: 12, maxWidth: 480, width: '100%', alignSelf: 'center' }}>
        <Button title="Track order" onPress={() => router.replace(`/order/${id}`)} />
        <Button title="Continue shopping" variant="ghost" onPress={() => router.replace('/customer/home')} />
      </View>
    </Screen>
  );
}
