import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { Redirect, router } from '../navigation/router';
import { Feather } from '../components/Icon';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { createEmployee } from '../lib/api';
import { authErrorMessage, isEmail } from '../lib/format';
import { Button, Card, Chip, Input, Loader, Screen, TopBar, Txt } from '../components/ui';

const POSITIONS = ['Store associate', 'Inventory manager', 'Order fulfilment', 'Customer support'];

const makePassword = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 10 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
};

export default function NewEmployee() {
  const { c } = useTheme();
  const { profile, role, initializing } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState({ name: '', email: '', phone: '', position: POSITIONS[0], password: makePassword() });
  const [errors, setErrors] = useState<any>({});
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);

  if (initializing) return <Loader />;
  if (role !== 'owner') return <Redirect href="/" />;
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  async function submit() {
    const e: any = {};
    if (form.name.trim().length < 2) e.name = 'Required';
    if (!isEmail(form.email)) e.email = 'Enter a valid email';
    if (form.password.length < 6) e.password = 'At least 6 characters';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await createEmployee(profile, form);
      setCreated({ ...form });
      toast(`${form.name} added to your team`);
    } catch (err) {
      toast(authErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  if (created) {
    return (
      <Screen>
        <TopBar title="Employee created" back={false} />
        <ScrollView contentContainerStyle={{ padding: 20, width: '100%', maxWidth: 640, alignSelf: 'center' }}>
          <View style={{ alignItems: 'center', marginVertical: 20 }}>
            <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.text, alignItems: 'center', justifyContent: 'center' }}>
              <Feather name="user-check" size={30} color={c.bg} />
            </View>
            <Txt variant="h2" center style={{ marginTop: 16 }}>
              {created.name} can now sign in
            </Txt>
            <Txt muted center style={{ marginTop: 6 }}>
              Share these login details with them. They can change the password later from their profile.
            </Txt>
          </View>
          <Card style={{ gap: 12, backgroundColor: c.surface, borderColor: c.surface }}>
            <Cred label="Email" value={created.email.trim().toLowerCase()} />
            <Cred label="Temporary password" value={created.password} />
            <Cred label="Role" value={`Employee · ${created.position}`} />
          </Card>
          <Button title="Done" onPress={() => router.back()} style={{ marginTop: 24 }} />
          <Button
            title="Add another"
            variant="ghost"
            onPress={() => {
              setCreated(null);
              setForm({ name: '', email: '', phone: '', position: POSITIONS[0], password: makePassword() });
            }}
            style={{ marginTop: 8 }}
          />
        </ScrollView>
      </Screen>
    );
  }

  return (
    <Screen>
      <TopBar title="Add employee" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingBottom: 40, width: '100%', maxWidth: 640, alignSelf: 'center' }}>
          <Txt muted style={{ marginBottom: 20 }}>
            Employees can process orders and manage inventory. They can{"'"}t see revenue, delete products or manage the team.
          </Txt>
          <Input label="Full name" icon="user" value={form.name} onChangeText={set('name')} error={errors.name} />
          <Input label="Work email" icon="mail" autoCapitalize="none" keyboardType="email-address" value={form.email} onChangeText={set('email')} error={errors.email} />
          <Input label="Phone (optional)" icon="phone" keyboardType="phone-pad" value={form.phone} onChangeText={set('phone')} />
          <Txt variant="caption" color={c.textSoft} style={{ marginBottom: 8 }}>
            Position
          </Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 }}>
            {POSITIONS.map((p) => (
              <Chip key={p} label={p} active={form.position === p} onPress={() => set('position')(p)} />
            ))}
          </View>
          <Input
            label="Temporary password"
            icon="key"
            value={form.password}
            onChangeText={set('password')}
            error={errors.password}
            autoCapitalize="none"
            hint="Auto-generated. You'll see it again after creating the account."
            right={<Feather name="refresh-cw" size={16} color={c.muted} onPress={() => set('password')(makePassword())} />}
          />
          <Button title="Create employee login" icon="user-plus" onPress={submit} loading={busy} style={{ marginTop: 8 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

function Cred({ label, value }: any) {
  return (
    <View>
      <Txt variant="caption" muted>
        {label}
      </Txt>
      <Txt weight="semibold" selectable>
        {value}
      </Txt>
    </View>
  );
}
