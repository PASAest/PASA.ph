import { router } from 'expo-router';
import { Linking, Platform } from 'react-native';
import { SITE_URL } from '@/config';

/** Opens the built-in PASA video call ("Meet now"). On the phone it opens in the browser, which has the camera and mic. */
export function openMeet(code: string, as: 'tutor' | 'student') {
  if (Platform.OS === 'web') router.push({ pathname: '/meet/[code]', params: { code, as } });
  else Linking.openURL(meetUrl(code, as));
}

/** The full link to a call. `as` tells the page who is joining, since the phone's browser isn't signed in. */
export const meetUrl = (code: string, as?: 'tutor' | 'student') => `${SITE_URL}/meet/${code}${as ? `?as=${as}` : ''}`;
