/**
 * Volt Electronics – React Native CLI + React Native Firebase
 * @format
 */

import React from 'react';
import { StatusBar, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { ThemeProvider, useTheme } from './src/context/ThemeContext';
import { AuthProvider } from './src/context/AuthContext';
import { StoreProvider } from './src/context/StoreContext';
import { ToastProvider } from './src/context/ToastContext';
import { navRef } from './src/navigation/router';
import RootNavigator from './src/navigation/RootNavigator';

function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <Main />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function Main() {
  const { c, isDark, ready } = useTheme();
  if (!ready) return <View style={{ flex: 1, backgroundColor: c.bg }} />;

  const base = isDark ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: { ...base.colors, background: c.bg, card: c.card, text: c.text, border: c.border, primary: c.text },
  };

  return (
    <AuthProvider>
      <StoreProvider>
        <ToastProvider>
          <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
          <NavigationContainer ref={navRef} theme={navTheme}>
            <RootNavigator />
          </NavigationContainer>
        </ToastProvider>
      </StoreProvider>
    </AuthProvider>
  );
}

export default App;
