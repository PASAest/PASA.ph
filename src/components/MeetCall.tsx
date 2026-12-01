import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Linking, View } from 'react-native';
import { Button, Text } from '@/components/ui';
import { meetUrl } from '@/lib/meet';
import { colors, font } from '@/theme';

export type MeetCallProps = { code: string; as?: 'tutor' | 'student' };

// In the Android app, "Meet now" opens the call in the phone's browser (see lib/meet), which has the camera and mic.
// This screen only shows if someone lands on /meet inside the app.
export function MeetCall({ code, as }: MeetCallProps) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14, backgroundColor: colors.bg }}>
      <Ionicons name="videocam" size={48} color={colors.primary} />
      <Text style={{ fontFamily: font.black, fontSize: 22, textAlign: 'center' }}>PASA Meet</Text>
      <Text variant="muted" style={{ textAlign: 'center' }}>
        The call opens in your phone’s browser.
      </Text>
      <Button title="Open the call" icon="open-outline" onPress={() => Linking.openURL(meetUrl(code, as))} />
      <Button title="Back" variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
    </View>
  );
}
