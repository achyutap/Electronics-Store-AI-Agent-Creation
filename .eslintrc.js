module.exports = {
  root: true,
  extends: '@react-native',
  rules: {
    // Screens use theme-dependent inline styles (colours come from useTheme()).
    'react-native/no-inline-styles': 'off',
  },
};
