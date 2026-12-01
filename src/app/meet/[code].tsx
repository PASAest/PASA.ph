import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { MeetCall } from '@/components/MeetCall';
import { setBrowserBarColor } from '@/theme';

// PASA Meet: the built-in video call for a tutoring session. Open to anyone with the session's private meeting code,
// so it also works in a phone's browser that isn't signed in to PASA.
export default function Meet() {
  const { code, as } = useLocalSearchParams<{ code: string; as?: string }>();
  useEffect(() => setBrowserBarColor('#0B1722'), []);
  return (
    <>
      <Stack.Screen options={{ title: 'PASA Meet' }} />
      <MeetCall code={String(code ?? '')} as={as === 'tutor' || as === 'student' ? as : undefined} />
    </>
  );
}
