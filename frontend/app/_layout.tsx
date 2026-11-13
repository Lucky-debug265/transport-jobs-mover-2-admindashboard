import React, { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { useAuthStore } from '../src/store/authStore';
import { useIdleLogout } from '../src/hooks/useIdleLogout';
import { COLORS } from '../src/constants/theme';

// Keep splash screen visible while fonts load
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const loadUser = useAuthStore((s) => s.loadUser);
  const touch = useAuthStore((s) => s.touch);
  const isLoading = useAuthStore((s) => s.isLoading);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const segments = useSegments();
  const router = useRouter();

  const [fontsLoaded] = useFonts({
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    feather: require('@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Feather.ttf'),
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    'material-community': require('@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/MaterialCommunityIcons.ttf'),
  });

  useEffect(() => {
    loadUser();
  }, [loadUser]);

  useEffect(() => {
    if (fontsLoaded) SplashScreen.hideAsync();
  }, [fontsLoaded]);

  useIdleLogout();

  // Admin-only guard: every screen outside the login group needs a session.
  const inAuthGroup = segments[0] === '(auth)';
  const isRoot = (segments as string[]).length === 0;
  useEffect(() => {
    if (isLoading || isAuthenticated || inAuthGroup || isRoot) return;
    router.replace('/(auth)/admin-login');
  }, [isLoading, isAuthenticated, inAuthGroup, isRoot, router]);

  if (!fontsLoaded) return null;

  return (
    <SafeAreaProvider>
      {/* Any touch anywhere counts as admin activity (never steals the touch). */}
      <View
        style={styles.root}
        onStartShouldSetResponderCapture={() => {
          touch();
          return false;
        }}
      >
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: COLORS.background },
          }}
        >
          <Stack.Screen name="index" />
          <Stack.Screen name="(auth)" />
          <Stack.Screen name="(admin)" />
          <Stack.Screen name="support-chat" />
        </Stack>
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
