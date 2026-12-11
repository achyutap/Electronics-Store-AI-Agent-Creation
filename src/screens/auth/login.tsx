import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from '../../navigation/router';
import { Feather } from '../../components/Icon';
import AuthShell from '../../components/AuthShell';
import { Button, Input, Txt } from '../../components/ui';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { getStoreConfig, login } from '../../lib/api';
import { authErrorMessage, isEmail } from '../../lib/format';
import { img } from '../../lib/catalog';

export default function Login() {
  const { c } = useTheme();
  const { blockedReason, clearBlocked } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<any>({});
  const [formError, setFormError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [needsOwner, setNeedsOwner] = useState(false);
  const pwRef = useRef(null);

  useEffect(() => {
    getStoreConfig()
      .then((cfg) => setNeedsOwner(!cfg))
      .catch(() => {});
  }, []);

  async function submit() {
    const e: any = {};
    if (!isEmail(email)) e.email = 'Enter a valid email';
    if (!password) e.password = 'Enter your password';
    setErrors(e);
    setFormError(null);
    clearBlocked();
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await login(email, password);
      router.replace('/');
    } catch (err) {
      setFormError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const banner = blockedReason || formError;

  return (
    <AuthShell kicker="Welcome back" title={'Sign in to\nyour store.'} image={img('1517336714731-489689fd1ca8', 1200)}>
      {needsOwner && (
        <Pressable
          onPress={() => router.push('/owner-setup')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 14, backgroundColor: c.accentSoft, marginBottom: 20 }}
        >
          <Feather name="key" size={18} color={c.accent} />
          <View style={{ flex: 1 }}>
            <Txt weight="semibold">First time here?</Txt>
            <Txt variant="small" muted>
              No owner exists yet. Set up the store owner account.
            </Txt>
          </View>
          <Feather name="chevron-right" size={18} color={c.muted} />
        </Pressable>
      )}

      {!!banner && (
        <View style={{ flexDirection: 'row', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: c.danger, marginBottom: 16, alignItems: 'center' }}>
          <Feather name="alert-circle" size={16} color={c.danger} />
          <Txt variant="small" color={c.danger} style={{ flex: 1 }}>
            {banner}
          </Txt>
        </View>
      )}

      <Input
        label="Email"
        icon="mail"
        placeholder="you@example.com"
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
        error={errors.email}
        returnKeyType="next"
        onSubmitEditing={() => pwRef.current?.focus()}
      />
      <Input
        ref={pwRef}
        label="Password"
        icon="lock"
        placeholder="Your password"
        secure
        autoComplete="password"
        value={password}
        onChangeText={setPassword}
        error={errors.password}
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      <Pressable onPress={() => router.push('/forgot')} hitSlop={8} style={{ alignSelf: 'flex-end', marginTop: -4, marginBottom: 22 }}>
          <Txt variant="small" weight="medium" color={c.textSoft}>
            Forgot password?
          </Txt>
      </Pressable>

      <Button title="Sign in" onPress={submit} loading={busy} iconRight="arrow-right" />

      <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: 24, gap: 6 }}>
        <Txt muted>New to Volt?</Txt>
        <Pressable onPress={() => router.push('/register')} hitSlop={8}>
            <Txt weight="semibold">Create an account</Txt>
        </Pressable>
      </View>

      <Txt variant="caption" muted center style={{ marginTop: 28 }}>
        Staff accounts are created by the store owner.
      </Txt>
    </AuthShell>
  );
}
