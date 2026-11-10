import React, { useEffect } from 'react';
import { Stack, useRouter } from 'expo-router';
import { useAuthStore } from '../../src/store/authStore';

export default function DriverLayout() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isLoading = useAuthStore((s) => s.isLoading);

  // ── Role guard: only 'driver' accounts may access this group ─────────────
  useEffect(() => {
    if (isLoading) return; // Wait for auth hydration
    if (!isAuthenticated || !user || user.user_type !== 'driver') {
      router.replace('/');
    }
  }, [isLoading, isAuthenticated, user?.user_type]);

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="dashboard" />
      <Stack.Screen name="verification" />
      <Stack.Screen name="job-details" />
      <Stack.Screen name="wallet" />
      <Stack.Screen name="history" />
      <Stack.Screen name="profile" />
      <Stack.Screen name="analytics" />
      <Stack.Screen name="suggestions" />
      <Stack.Screen name="help-feedback" />
      <Stack.Screen name="contact-support" />
    </Stack>
  );
}
