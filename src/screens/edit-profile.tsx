import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { Redirect, router } from '../navigation/router';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { resetPassword, updateMyProfile } from '../lib/api';
import { Button, Input, Loader, Screen, TopBar, Txt } from '../components/ui';

export default function EditProfileScreen() {
  const { user, profile, initializing } = useAuth();
  if (initializing) return <Loader />;
  if (!user || !profile) return <Redirect href="/" />;
  return <EditProfile user={user} profile={profile} />;
}

function EditProfile({ user, profile }: any) {
  const toast = useToast();
  const a = profile?.address || {};
  const [form, setForm] = useState({
    name: profile?.name || '',
    phone: profile?.phone || '',
    line1: a.line1 || '',
    line2: a.line2 || '',
    city: a.city || '',
    state: a.state || '',
    pincode: a.pincode || '',
  });
  const [errors, setErrors] = useState<any>({});
  const [busy, setBusy] = useState(false);
  const isCustomer = profile.role === 'customer';
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  async function save() {
    const e: any = {};
    if (form.name.trim().length < 2) e.name = 'Enter your name';
    if (form.phone && !/^\+?[0-9 ]{10,14}$/.test(form.phone.trim())) e.phone = 'Enter a valid phone';
    if (form.pincode && !/^[1-9][0-9]{5}$/.test(form.pincode.trim())) e.pincode = '6-digit PIN';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const patch: any = { name: form.name.trim(), phone: form.phone.trim() };
      if (isCustomer && form.line1.trim()) {
        patch.address = {
          fullName: form.name.trim(),
          phone: form.phone.trim(),
          line1: form.line1.trim(),
          line2: form.line2.trim(),
          city: form.city.trim(),
          state: form.state.trim(),
          pincode: form.pincode.trim(),
        };
      }
      await updateMyProfile(user.uid, patch);
      toast('Profile saved');
      router.back();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <TopBar title="Edit profile" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingBottom: 40, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
          <Input label="Full name" icon="user" value={form.name} onChangeText={set('name')} error={errors.name} />
          <Input label="Email" icon="mail" value={profile.email} editable={false} hint="Email can't be changed" />
          <Input label="Phone" icon="phone" keyboardType="phone-pad" value={form.phone} onChangeText={set('phone')} error={errors.phone} />

          {isCustomer && (
            <>
              <Txt variant="overline" muted style={{ marginTop: 14, marginBottom: 12 }}>
                Default delivery address
              </Txt>
              <Input label="House no., building, street" value={form.line1} onChangeText={set('line1')} />
              <Input label="Area, landmark" value={form.line2} onChangeText={set('line2')} />
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <Input label="City" value={form.city} onChangeText={set('city')} style={{ flex: 1 }} />
                <Input label="PIN code" keyboardType="number-pad" maxLength={6} value={form.pincode} onChangeText={set('pincode')} error={errors.pincode} style={{ flex: 1 }} />
              </View>
              <Input label="State" value={form.state} onChangeText={set('state')} />
            </>
          )}

          <Button title="Save changes" onPress={save} loading={busy} style={{ marginTop: 8 }} />
          <Button
            title="Send password reset email"
            variant="ghost"
            icon="key"
            style={{ marginTop: 8 }}
            onPress={() => resetPassword(profile.email).then(() => toast(`Reset link sent to ${profile.email}`, 'info')).catch((e) => toast(e.message, 'error'))}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
