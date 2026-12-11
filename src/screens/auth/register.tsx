import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from '../../navigation/router';
import AuthShell from '../../components/AuthShell';
import { Button, Input, Txt } from '../../components/ui';
import { useTheme } from '../../context/ThemeContext';
import { registerCustomer } from '../../lib/api';
import { authErrorMessage, isEmail } from '../../lib/format';
import { img } from '../../lib/catalog';

export default function Register() {
  const { c } = useTheme();
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '', confirm: '' });
  const [errors, setErrors] = useState<any>({});
  const [formError, setFormError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  async function submit() {
    const e: any = {};
    if (form.name.trim().length < 2) e.name = 'Enter your full name';
    if (!isEmail(form.email)) e.email = 'Enter a valid email';
    if (form.phone && !/^\+?[0-9 ]{10,14}$/.test(form.phone.trim())) e.phone = 'Enter a valid phone number';
    if (form.password.length < 6) e.password = 'At least 6 characters';
    if (form.confirm !== form.password) e.confirm = "Passwords don't match";
    setErrors(e);
    setFormError(null);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await registerCustomer(form);
      router.replace('/');
    } catch (err) {
      setFormError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      back
      kicker="Join Volt"
      title={'Create your\naccount.'}
      image={img('1505740420928-5e560c06d30e', 1200)}
      subtitle="Track orders, save favourites and check out faster."
    >
      {!!formError && (
        <Txt variant="small" color={c.danger} style={{ marginBottom: 14 }}>
          {formError}
        </Txt>
      )}
      <Input label="Full name" icon="user" placeholder="Aarav Sharma" value={form.name} onChangeText={set('name')} error={errors.name} autoComplete="name" />
      <Input label="Email" icon="mail" placeholder="you@example.com" autoCapitalize="none" keyboardType="email-address" value={form.email} onChangeText={set('email')} error={errors.email} autoComplete="email" />
      <Input label="Phone (optional)" icon="phone" placeholder="98765 43210" keyboardType="phone-pad" value={form.phone} onChangeText={set('phone')} error={errors.phone} />
      <Input label="Password" icon="lock" placeholder="At least 6 characters" secure value={form.password} onChangeText={set('password')} error={errors.password} />
      <Input label="Confirm password" icon="lock" placeholder="Repeat password" secure value={form.confirm} onChangeText={set('confirm')} error={errors.confirm} onSubmitEditing={submit} />

      <Button title="Create account" onPress={submit} loading={busy} style={{ marginTop: 8 }} />

      <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: 24, gap: 6 }}>
        <Txt muted>Already have an account?</Txt>
        <Pressable onPress={() => router.back()} hitSlop={8}>
            <Txt weight="semibold">Sign in</Txt>
        </Pressable>
      </View>
    </AuthShell>
  );
}
