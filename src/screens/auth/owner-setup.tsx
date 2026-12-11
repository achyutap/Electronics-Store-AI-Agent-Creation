import { useState } from 'react';
import { View } from 'react-native';
import { router } from '../../navigation/router';
import { Feather } from '../../components/Icon';
import AuthShell from '../../components/AuthShell';
import { Button, Input, Txt } from '../../components/ui';
import { useTheme } from '../../context/ThemeContext';
import { setupOwner } from '../../lib/api';
import { authErrorMessage, isEmail } from '../../lib/format';
import { img } from '../../lib/catalog';

export default function OwnerSetup() {
  const { c } = useTheme();
  const [form, setForm] = useState({ storeName: 'Volt Electronics', name: '', email: '', phone: '', password: '' });
  const [errors, setErrors] = useState<any>({});
  const [formError, setFormError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  async function submit() {
    const e: any = {};
    if (!form.storeName.trim()) e.storeName = 'Give your store a name';
    if (form.name.trim().length < 2) e.name = 'Enter your full name';
    if (!isEmail(form.email)) e.email = 'Enter a valid email';
    if (form.password.length < 6) e.password = 'At least 6 characters';
    setErrors(e);
    setFormError(null);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await setupOwner(form);
      router.replace('/');
    } catch (err) {
      setFormError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell back kicker="One-time setup" title={'Claim your\nstore.'} image={img('1527443224154-c4a3942d3acf', 1200)}>
      <View style={{ flexDirection: 'row', gap: 12, padding: 14, borderRadius: 14, backgroundColor: c.surface, marginBottom: 22 }}>
        <Feather name="shield" size={18} color={c.textSoft} style={{ marginTop: 2 }} />
        <Txt variant="small" color={c.textSoft} style={{ flex: 1 }}>
          The first person to finish this becomes the owner. The owner can add products, see revenue and create employee
          logins. This screen disappears once an owner exists.
        </Txt>
      </View>
      {!!formError && (
        <Txt variant="small" color={c.danger} style={{ marginBottom: 14 }}>
          {formError}
        </Txt>
      )}
      <Input label="Store name" icon="shopping-bag" value={form.storeName} onChangeText={set('storeName')} error={errors.storeName} />
      <Input label="Owner name" icon="user" placeholder="Your full name" value={form.name} onChangeText={set('name')} error={errors.name} />
      <Input label="Email" icon="mail" placeholder="owner@store.com" autoCapitalize="none" keyboardType="email-address" value={form.email} onChangeText={set('email')} error={errors.email} />
      <Input label="Phone (optional)" icon="phone" keyboardType="phone-pad" value={form.phone} onChangeText={set('phone')} />
      <Input label="Password" icon="lock" secure placeholder="At least 6 characters" value={form.password} onChangeText={set('password')} error={errors.password} />
      <Button title="Create owner account" onPress={submit} loading={busy} style={{ marginTop: 8 }} />
    </AuthShell>
  );
}
