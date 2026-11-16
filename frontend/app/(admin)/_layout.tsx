import React, { useEffect } from 'react';
import { Stack, useRouter } from 'expo-router';
import { useAuthStore } from '../../src/store/authStore';

export default function AdminLayout() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isLoading = useAuthStore((s) => s.isLoading);

  // ── Role guard: only 'admin' accounts may access this group ─────────────
  useEffect(() => {
    if (isLoading) return; // Wait for auth hydration
    if (!isAuthenticated || !user || user.user_type !== 'admin') {
      router.replace('/');
    }
  }, [isLoading, isAuthenticated, user?.user_type]);

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="dashboard" />
      <Stack.Screen name="users" />
      <Stack.Screen name="verified-drivers" />
      <Stack.Screen name="pending-drivers" />
      <Stack.Screen name="blocked-drivers" />
      <Stack.Screen name="jobs-started" />
      <Stack.Screen name="in-progress" />
      <Stack.Screen name="accepted-quotes" />
      <Stack.Screen name="disputes" />
      <Stack.Screen name="refunds" />
      <Stack.Screen name="withdrawals" />
      <Stack.Screen name="revenue" />
      <Stack.Screen name="late-reports" />
      <Stack.Screen name="suggestions" />
      <Stack.Screen name="manage-admins" />
      <Stack.Screen name="wallet" />
    </Stack>
  );
}
