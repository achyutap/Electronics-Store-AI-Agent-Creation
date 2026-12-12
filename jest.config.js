module.exports = {
  preset: '@react-native/jest-preset',
  // These packages ship untranspiled ES modules, so Jest has to run them through Babel too.
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-native-firebase|@react-native-async-storage|@react-navigation|react-native-safe-area-context|react-native-screens|react-native-svg)/)',
  ],
  setupFiles: ['<rootDir>/jest.setup.js'],
};
