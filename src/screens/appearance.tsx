import { ScrollView } from 'react-native';
import ThemePicker from '../components/ThemePicker';
import { Screen, TopBar, Txt } from '../components/ui';

export default function Appearance() {
  return (
    <Screen>
      <TopBar title="Appearance" />
      <ScrollView contentContainerStyle={{ padding: 20, width: '100%', maxWidth: 640, alignSelf: 'center' }}>
        <Txt muted style={{ marginBottom: 18 }}>
          Pick a palette and how it should look. Saved on this device.
        </Txt>
        <ThemePicker />
      </ScrollView>
    </Screen>
  );
}
