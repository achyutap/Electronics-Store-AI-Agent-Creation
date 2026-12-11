import { useEffect, useState } from 'react';
import { FlatList, Switch, View } from 'react-native';
import { Redirect, router } from '../../navigation/router';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useStaffData } from '../../context/StaffData';
import { useToast } from '../../context/ToastContext';
import { setAiForEmployees, setEmployeeActive, subscribeEmployees } from '../../lib/api';
import { dateShort } from '../../lib/format';
import { confirm } from '../../components/AccountScreen';
import { Avatar, Button, Card, EmptyState, Loader, PageTitle, Screen, Tag, Txt } from '../../components/ui';

export default function Team() {
  const { c } = useTheme();
  const { profile, role, initializing } = useAuth();
  const { orders, storeConfig } = useStaffData();
  const toast = useToast();
  const [team, setTeam] = useState(null);

  useEffect(() => {
    if (role !== 'owner') return;
    return subscribeEmployees(setTeam, () => setTeam([]));
  }, [role]);

  if (initializing) return <Loader />;
  if (role !== 'owner') return <Redirect href="/staff/dashboard" />;
  if (!team) return <Loader />;

  // How many status updates each staff member has made (from order history).
  const actions = {};
  (orders || []).forEach((o) => (o.history || []).slice(1).forEach((h) => (actions[h.by] = (actions[h.by] || 0) + 1)));

  const toggle = (emp) => {
    const go = async () => {
      try {
        await setEmployeeActive(emp.id, !emp.active);
        toast(emp.active ? `${emp.name} deactivated` : `${emp.name} reactivated`, 'info');
      } catch (e) {
        toast(e.message, 'error');
      }
    };
    if (emp.active) confirm(`Deactivate ${emp.name}?`, 'They will be signed out and blocked from logging in until reactivated.', go, 'Deactivate');
    else go();
  };

  const active = team.filter((t) => t.active).length;
  const aiOn = storeConfig?.aiForEmployees === true;
  const toggleAi = async (on: boolean) => {
    try {
      await setAiForEmployees(on);
      toast(on ? 'Employees can now use the Assistant' : 'The Assistant is now owner-only', 'info');
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <Screen>
      <View style={{ flex: 1, width: '100%', maxWidth: 860, alignSelf: 'center' }}>
        <PageTitle overline={`${active} active · ${team.length - active} inactive`} title="Team" />
        <FlatList
          data={team}
          keyExtractor={(e) => e.id}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40, gap: 12 }}
          ListHeaderComponent={
            <View style={{ gap: 12, marginBottom: 12 }}>
              <Button title="Add employee" icon="user-plus" onPress={() => router.push('/new-employee')} />
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Avatar name={profile.name} />
                <View style={{ flex: 1 }}>
                  <Txt weight="semibold">{profile.name} (you)</Txt>
                  <Txt variant="caption" muted>
                    {profile.email}
                  </Txt>
                </View>
                <Tag label="Owner" tone="accent" />
              </Card>
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Txt weight="semibold">Let employees use the Assistant</Txt>
                  <Txt variant="caption" muted style={{ marginTop: 2 }}>
                    {aiOn ? 'Employees see the Assistant tab (read-only data, emails need approval).' : 'Only you see the Assistant tab.'}
                  </Txt>
                </View>
                <Switch
                  value={aiOn}
                  onValueChange={toggleAi}
                  trackColor={{ true: c.text, false: c.border }}
                  thumbColor={c.card}
                  ios_backgroundColor={c.border}
                />
              </Card>
              {team.length > 0 && (
                <Txt variant="overline" muted style={{ marginTop: 10 }}>
                  Employees
                </Txt>
              )}
            </View>
          }
          renderItem={({ item: e }) => (
            <Card style={{ opacity: e.active ? 1 : 0.6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Avatar name={e.name} />
                <View style={{ flex: 1 }}>
                  <Txt weight="semibold">{e.name}</Txt>
                  <Txt variant="caption" muted>
                    {e.email}
                  </Txt>
                </View>
                <Switch
                  value={!!e.active}
                  onValueChange={() => toggle(e)}
                  trackColor={{ true: c.text, false: c.border }}
                  thumbColor={c.card}
                  ios_backgroundColor={c.border}
                />
              </View>
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 12, flexWrap: 'wrap' }}>
                <Tag label={e.position || 'Employee'} />
                <Tag label={e.active ? 'Active' : 'Deactivated'} tone={e.active ? 'success' : 'danger'} />
                <Tag label={`${actions[e.name] || 0} order updates`} />
                <Tag label={`Joined ${dateShort(e.createdAt)}`} />
              </View>
            </Card>
          )}
          ListEmptyComponent={<EmptyState icon="users" title="No employees yet" message="Create logins for your staff so they can manage orders and inventory." />}
        />
      </View>
    </Screen>
  );
}
