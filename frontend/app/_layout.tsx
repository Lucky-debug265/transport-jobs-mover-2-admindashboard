import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { showAlert } from '../src/utils/alert';
import { Stack, useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useAuthStore } from '../src/store/authStore';
import { useLanguageStore } from '../src/store/languageStore';
import { COLORS } from '../src/constants/theme';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import {
  extractSessionId,
  completeGoogleSession,
  routeAfterGoogle,
  googleErrorMessage,
} from '../src/services/googleAuth';

// Keep splash screen visible while fonts load
SplashScreen.preventAutoHideAsync();

function stripSessionIdFromWebUrl() {
  const { pathname, search, hash } = window.location;
  const clean = (s: string, prefix: string) => {
    const params = new URLSearchParams(s.replace(/^[?#]/, ''));
    params.delete('session_id');
    const out = params.toString();
    return out ? prefix + out : '';
  };
  window.history.replaceState(window.history.state, '', pathname + clean(search, '?') + clean(hash, '#'));
}

export default function RootLayout() {
  const router = useRouter();
  const loadUser = useAuthStore((state) => state.loadUser);
  const hydrateLang = useLanguageStore((s) => s.hydrate);

  // Load icon fonts explicitly so @expo/vector-icons renders correctly on web
  const [fontsLoaded] = useFonts({
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    feather: require('@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Feather.ttf'),
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    'material-community': require('@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/MaterialCommunityIcons.ttf'),
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    anticon: require('@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/AntDesign.ttf'),
  });

  useEffect(() => {
    if (fontsLoaded) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded]);

  useEffect(() => {
    hydrateLang();
    loadUser();
  }, []);

  // Google sign-in return: web redirect, Android cold start, or hot deep link.
  useEffect(() => {
    const handle = async (url: string | null, isWeb = false) => {
      const sessionId = extractSessionId(url);
      if (!sessionId) return;
      try {
        const result = await completeGoogleSession(sessionId);
        if (isWeb && result.kind !== 'duplicate') stripSessionIdFromWebUrl();
        routeAfterGoogle(router, result);
      } catch (error) {
        if (isWeb) stripSessionIdFromWebUrl();
        showAlert('Google Sign-In', googleErrorMessage(error));
      }
    };
    if (Platform.OS === 'web') {
      handle(window.location.href, true);
      return;
    }
    Linking.getInitialURL().then((url) => handle(url));
    const sub = Linking.addEventListener('url', ({ url }) => handle(url));
    return () => sub.remove();
  }, []);

  // Block render until icon fonts are ready
  if (!fontsLoaded) return null;

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: COLORS.background },
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(user)" />
        <Stack.Screen name="(driver)" />
        <Stack.Screen name="(admin)" />
        <Stack.Screen name="terms" />
        <Stack.Screen name="privacy" />
        <Stack.Screen name="refund-policy" />
      </Stack>
    </SafeAreaProvider>
  );
}
