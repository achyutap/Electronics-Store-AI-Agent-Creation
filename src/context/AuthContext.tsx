import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut } from '@react-native-firebase/auth';
import { doc, onSnapshot } from '@react-native-firebase/firestore';
import { auth, db } from '../lib/firebase';

const AuthContext = createContext(null);

export function AuthProvider({ children }: any) {
  // undefined = still checking the persisted session
  const [user, setUser] = useState(auth ? undefined : null);
  // profile snapshot tagged with the uid it belongs to, so stale data is never shown
  const [snap, setSnap] = useState({ uid: null, data: null, loaded: false });
  const [blockedReason, setBlockedReason] = useState(null);

  useEffect(() => {
    if (!auth) return;
    return onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (u) setBlockedReason(null);
    });
  }, []);

  const uid = user?.uid;
  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      doc(db, 'users', uid),
      (d) => {
        if (!d.exists()) {
          // Profile doc is written right after sign-up; index shows a pending state until it lands.
          setSnap({ uid, data: null, loaded: true });
          return;
        }
        const data: any = { uid, ...d.data() };
        if (data.active === false) {
          setBlockedReason('Your account has been deactivated. Contact the store owner.');
          signOut(auth);
          return;
        }
        setSnap({ uid, data, loaded: true });
      },
      () => setSnap({ uid, data: null, loaded: true })
    );
  }, [uid]);

  const value = useMemo(() => {
    const mine = uid && snap.uid === uid;
    const profile = mine ? snap.data : null;
    return {
      user,
      profile,
      role: profile?.role ?? null,
      initializing: user === undefined || (!!user && !(mine && snap.loaded)),
      blockedReason,
      clearBlocked: () => setBlockedReason(null),
    };
  }, [user, uid, snap, blockedReason]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
