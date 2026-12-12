/* eslint-env jest */
/* Mocks for native modules that don't exist under Jest (no phone, no Firebase). */

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// Firebase modular API: every export is a stub. Listeners report "signed out" and return an unsubscribe.
function mockFirebase(overrides = {}) {
  const unsubscribe = () => {};
  const base = {
    __esModule: true,
    onAuthStateChanged: jest.fn((_auth, cb) => {
      cb(null);
      return unsubscribe;
    }),
    onSnapshot: jest.fn(() => unsubscribe),
    ...overrides,
  };
  return new Proxy(base, {
    get: (target, key) => {
      if (key in target) return target[key];
      if (typeof key === 'symbol' || key === 'then') return undefined;
      target[key] = jest.fn(() => ({}));
      return target[key];
    },
  });
}

jest.mock('@react-native-firebase/app', () => mockFirebase({ getApps: jest.fn(() => []) }));
jest.mock('@react-native-firebase/auth', () => mockFirebase());
jest.mock('@react-native-firebase/firestore', () => mockFirebase());

// Icons: every lucide icon renders as nothing (the package ships .mjs files Jest can't load).
jest.mock('lucide-react-native', () =>
  new Proxy({ __esModule: true }, {
    get: (target, key) => (key in target || typeof key === 'symbol' || key === 'then' ? target[key] : () => null),
  }),
);
