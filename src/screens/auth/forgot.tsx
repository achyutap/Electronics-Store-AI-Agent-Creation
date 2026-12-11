import { useState } from 'react';
import { View } from 'react-native';
import { router } from '../../navigation/router';
import { Feather } from '../../components/Icon';
import AuthShell from '../../components/AuthShell';
import { Button, Input, Txt } from '../../components/ui';
import { useTheme } from '../../context/ThemeContext';
import { resetPassword } from '../../lib/api';
import { authErrorMessage, isEmail } from '../../lib/format';
import { img } from '../../lib/catalog';

export default function Forgot() {
  const { c } = useTheme();
  const [email, setEmail] = useState('');
  const [error, setError] = useState(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!isEmail(email)) return setError('Enter a valid email');
    setError(null);
    setBusy(true);
    try {
      await resetPassword(email);
      setSent(true);
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell back kicker="Account recovery" title={'Reset your\npassword.'} image={img('1587829741301-dc798b83add3', 1200)}>
      {sent ? (
        <View style={{ alignItems: 'center', paddingTop: 12 }}>
          <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
            <Feather name="mail" size={26} color={c.text} />
          </View>
          <Txt variant="h2" center>
            Check your inbox
          </Txt>
          <Txt muted center style={{ marginTop: 8, marginBottom: 28 }}>
            If an account exists for {email.trim()}, a reset link is on its way.
          </Txt>
          <Button title="Back to sign in" onPress={() => router.replace('/login')} />
        </View>
      ) : (
        <>
          <Txt muted style={{ marginBottom: 20 }}>
            Enter the email you signed up with and we{"'"}ll send you a reset link.
          </Txt>
          <Input label="Email" icon="mail" autoCapitalize="none" keyboardType="email-address" placeholder="you@example.com" value={email} onChangeText={setEmail} error={error} onSubmitEditing={submit} />
          <Button title="Send reset link" onPress={submit} loading={busy} />
        </>
      )}
    </AuthShell>
  );
}
