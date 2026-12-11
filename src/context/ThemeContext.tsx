import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PALETTES } from '../theme/palettes';

const ThemeContext = createContext(null);
const STORAGE_KEY = 'volt.theme.v1';

export function ThemeProvider({ children }: any) {
  const system = useColorScheme();
  const [palette, setPalette] = useState('monochrome'); // monochrome | slate | sandstone
  const [mode, setMode] = useState('system'); // light | dark | system
  const [ready, setReady] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        const saved = JSON.parse(raw);
        if (saved.palette && PALETTES[saved.palette]) setPalette(saved.palette);
        if (['light', 'dark', 'system'].includes(saved.mode)) setMode(saved.mode);
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (ready) AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ palette, mode })).catch(() => {});
  }, [palette, mode, ready]);

  const isDark = mode === 'system' ? system === 'dark' : mode === 'dark';

  const value = useMemo(
    () => ({
      c: PALETTES[palette][isDark ? 'dark' : 'light'],
      isDark,
      palette,
      mode,
      setPalette,
      setMode,
      toggleDark: () => setMode(isDark ? 'light' : 'dark'),
      ready,
    }),
    [palette, mode, isDark, ready]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
