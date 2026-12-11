import { getApp, getApps, initializeApp } from '@react-native-firebase/app';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  signOut,
  updateProfile,
} from '@react-native-firebase/auth';
import { connectFirestoreEmulator, getFirestore } from '@react-native-firebase/firestore';

// Firebase is configured natively from android/app/google-services.json
// (and ios/GoogleService-Info.plist), exactly like any React Native Firebase app.
export const auth = getAuth();
export const db = getFirestore();

/**
 * Optional: run against the local Firebase Emulator Suite instead of the cloud.
 * Set USE_EMULATOR to true and start `firebase emulators:start --only auth,firestore`.
 * 10.0.2.2 is how the Android emulator reaches your PC's localhost.
 */
const USE_EMULATOR = false;
const EMULATOR_HOST = '10.0.2.2';
const AUTH_PORT = 9099;
const FIRESTORE_PORT = 8080;
if (__DEV__ && USE_EMULATOR) {
  connectAuthEmulator(auth, `http://${EMULATOR_HOST}:${AUTH_PORT}`);
  connectFirestoreEmulator(db, EMULATOR_HOST, FIRESTORE_PORT);
}

/**
 * Creating a Firebase Auth user from the client normally signs that user in,
 * which would kick the owner out of their own session. We create employees on a
 * second Firebase app instance so the owner stays logged in.
 */
export async function createUserOnSecondaryApp(email: string, password: string, displayName?: string) {
  const name = 'volt-secondary';
  const opts = getApp().options;
  // RN Firebase validates databaseURL even though we only use Auth here;
  // Firestore-only projects don't have one in google-services.json, so supply the default.
  const secondary =
    getApps().find((a) => a.name === name) ||
    (await initializeApp(
      { ...opts, databaseURL: opts.databaseURL || `https://${opts.projectId}-default-rtdb.firebaseio.com` },
      name,
    ));
  const secondaryAuth = getAuth(secondary);
  if (__DEV__ && USE_EMULATOR) connectAuthEmulator(secondaryAuth, `http://${EMULATOR_HOST}:${AUTH_PORT}`);
  const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
  if (displayName) await updateProfile(cred.user, { displayName });
  const uid = cred.user.uid;
  await signOut(secondaryAuth);
  return uid;
}
