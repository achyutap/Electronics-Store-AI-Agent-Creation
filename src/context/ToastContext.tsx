import { createContext, useCallback, useContext, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '../components/Icon';
import { useTheme } from './ThemeContext';
import { Txt } from '../components/ui';

const ToastContext = createContext<(message: string, type?: 'success' | 'error' | 'info') => void>(() => {});

export function ToastProvider({ children }: any) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState(null);
  const [anim] = useState(() => new Animated.Value(0));
  const timer = useRef(null);

  const show = useCallback(
    (message, type = 'success') => {
      clearTimeout(timer.current);
      setToast({ message, type });
      Animated.spring(anim, { toValue: 1, useNativeDriver: true, friction: 8 }).start();
      timer.current = setTimeout(() => {
        Animated.timing(anim, { toValue: 0, duration: 200, useNativeDriver: true }).start(() =>
          setToast(null)
        );
      }, 2400);
    },
    [anim]
  );

  const icon = toast?.type === 'error' ? 'alert-circle' : toast?.type === 'info' ? 'info' : 'check-circle';
  const tint = toast?.type === 'error' ? c.danger : toast?.type === 'info' ? c.info : c.success;

  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.wrap,
            {
              top: insets.top + 10,
              opacity: anim,
              transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-20, 0] }) }],
            },
          ]}
        >
          <View style={[styles.toast, { backgroundColor: c.text }]}>
            <Feather name={icon} size={18} color={tint} />
            <Txt weight="medium" style={{ color: c.bg, flex: 1 }} numberOfLines={2}>
              {toast.message}
            </Txt>
          </View>
        </Animated.View>
      )}
    </ToastContext.Provider>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center', zIndex: 999 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
    maxWidth: 480,
    width: '100%',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
});

export const useToast = () => useContext(ToastContext);
