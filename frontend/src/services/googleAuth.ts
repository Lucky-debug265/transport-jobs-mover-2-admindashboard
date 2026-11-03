import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { authAPI } from './api';
import { useAuthStore } from '../store/authStore';

WebBrowser.maybeCompleteAuthSession();

const AUTH_BASE = 'https://auth.emergentagent.com/';
const PENDING_ROLE_KEY = 'pendingGoogleRole';
// session_ids are one-time use — never send the same one twice (deep link
// listener, cold-start URL and the auth-session result can all surface it).
const sentSessionIds = new Set<string>();

export type GoogleRole = 'user' | 'driver' | null;

export type GoogleResult =
  | { kind: 'signed_in'; userType: 'user' | 'driver' }
  | { kind: 'needs_profile'; params: Record<string, string> }
  | { kind: 'duplicate' };

export function extractSessionId(url?: string | null): string | null {
  if (!url) return null;
  const match = url.match(/[?#&]session_id=([^&#]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * Opens Google sign-in. On web the page navigates away and the root layout
 * picks up the session_id on return (returns null). On mobile it resolves
 * with the session_id, or null if the user cancelled.
 */
export async function startGoogleSignIn(role: GoogleRole): Promise<string | null> {
  if (role) await AsyncStorage.setItem(PENDING_ROLE_KEY, role);
  else await AsyncStorage.removeItem(PENDING_ROLE_KEY);

  if (Platform.OS === 'web') {
    const redirectUrl = window.location.origin + '/';
    window.location.href = `${AUTH_BASE}?redirect=${encodeURIComponent(redirectUrl)}`;
    return null;
  }

  const redirectUrl = Linking.createURL('');
  const authUrl = `${AUTH_BASE}?redirect=${encodeURIComponent(redirectUrl)}`;
  let listenerUrl: string | null = null;
  const sub = Linking.addEventListener('url', ({ url }) => {
    if (extractSessionId(url)) listenerUrl = url;
  });
  try {
    const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUrl);
    const resultUrl = result.type === 'success' ? result.url : null;
    return (
      extractSessionId(resultUrl) ||
      extractSessionId(listenerUrl) ||
      extractSessionId(await Linking.getInitialURL())
    );
  } finally {
    sub.remove();
  }
}

/** Exchange a session_id for a Mover session (or a sign-up ticket). */
export async function completeGoogleSession(sessionId: string): Promise<GoogleResult> {
  if (sentSessionIds.has(sessionId)) return { kind: 'duplicate' };
  sentSessionIds.add(sessionId);

  const role = (await AsyncStorage.getItem(PENDING_ROLE_KEY)) as GoogleRole;
  const response = await authAPI.googleSession(sessionId, role);
  await AsyncStorage.removeItem(PENDING_ROLE_KEY);
  const data = response.data;

  if (data.requires_profile) {
    return {
      kind: 'needs_profile',
      params: {
        ticket: data.signup_ticket,
        email: data.email || '',
        full_name: data.full_name || '',
        surname: data.surname || '',
        user_type: data.user_type || '',
      },
    };
  }
  await useAuthStore.getState().setSession(data.token, data.user);
  return { kind: 'signed_in', userType: data.user.user_type };
}

export function googleErrorMessage(error: any): string {
  const detail = error?.response?.data?.detail;
  return typeof detail === 'string' ? detail : 'Google sign-in failed. Please try again.';
}

/** Send the user where they belong once the Google exchange is done. */
export function routeAfterGoogle(router: { replace: (href: any) => void }, result: GoogleResult) {
  if (result.kind === 'needs_profile') {
    router.replace({ pathname: '/google-complete', params: result.params });
  } else if (result.kind === 'signed_in') {
    router.replace(result.userType === 'driver' ? '/(driver)/dashboard' : '/(user)/dashboard');
  }
}

/** Full mobile flow used by the login / register buttons. */
export async function signInWithGoogle(
  router: { replace: (href: any) => void },
  role: GoogleRole,
): Promise<void> {
  const sessionId = await startGoogleSignIn(role);
  if (!sessionId) return; // web navigated away, or user cancelled
  routeAfterGoogle(router, await completeGoogleSession(sessionId));
}
