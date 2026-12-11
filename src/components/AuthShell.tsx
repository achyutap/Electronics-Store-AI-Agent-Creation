import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Image } from './Img';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from '../navigation/router';
import { useTheme } from '../context/ThemeContext';
import { IconButton, Txt } from './ui';
import { img } from '../lib/catalog';

/** Shared frame for login / register / setup: image header + content sheet. */
export default function AuthShell({ image, kicker, title, subtitle, children, back }: any) {
  const { c, isDark, toggleDark } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }} bounces={false}>
        <View style={{ height: 250 + insets.top }}>
          <Image source={image || img('1496181133206-80ce9b88a853', 1200)} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.42)' }]} />
          <View style={{ position: 'absolute', top: insets.top + 8, left: 12, right: 12, flexDirection: 'row', alignItems: 'center' }}>
            {back ? (
              <IconButton icon="arrow-left" color="#fff" onPress={() => (router.canGoBack() ? router.back() : router.replace('/login'))} />
            ) : (
              <Txt variant="h2" color="#fff" style={{ paddingLeft: 8, letterSpacing: 1 }} weight="black">
                VOLT.
              </Txt>
            )}
            <View style={{ flex: 1 }} />
            <IconButton icon={isDark ? 'sun' : 'moon'} color="#fff" onPress={toggleDark} />
          </View>
          <View style={{ position: 'absolute', left: 24, right: 24, bottom: 44 }}>
            {!!kicker && (
              <Txt variant="overline" color="rgba(255,255,255,0.75)" style={{ marginBottom: 8 }}>
                {kicker}
              </Txt>
            )}
            <Txt variant="display" color="#fff">
              {title}
            </Txt>
          </View>
        </View>
        <View style={[styles.sheet, { backgroundColor: c.bg, paddingBottom: insets.bottom + 24 }]}>
          {!!subtitle && (
            <Txt muted style={{ marginBottom: 22 }}>
              {subtitle}
            </Txt>
          )}
          {children}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  sheet: {
    flex: 1,
    marginTop: -24,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 24,
    paddingTop: 28,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
});
