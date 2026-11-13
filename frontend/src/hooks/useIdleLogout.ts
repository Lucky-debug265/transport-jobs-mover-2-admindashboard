import { useEffect } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import { router } from 'expo-router';
import { useAuthStore } from '../store/authStore';

/** Signs the admin out after 30 minutes without any interaction. */
export function useIdleLogout() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  useEffect(() => {
    if (!isAuthenticated) return;
    const { isIdleExpired, logout } = useAuthStore.getState();

    const check = async () => {
      if (!(await isIdleExpired())) return;
      await logout();
      router.replace('/(auth)/admin-login');
      const msg = 'You were signed out after 30 minutes of inactivity.';
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('Signed out', msg);
    };

    const timer = setInterval(check, 30000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
    // On web, typing and scrolling also count as activity.
    const touch = useAuthStore.getState().touch;
    const webEvents = ['keydown', 'wheel', 'scroll'];
    if (Platform.OS === 'web') webEvents.forEach((e) => window.addEventListener(e, touch, true));
    return () => {
      clearInterval(timer);
      sub.remove();
      if (Platform.OS === 'web') webEvents.forEach((e) => window.removeEventListener(e, touch, true));
    };
  }, [isAuthenticated]);
}
