/**
 * useNavigationReset
 * Resets navigation stack to root '/'.
 * Uses expo-router's router.replace('/') which correctly replaces the
 * history stack in Expo Router (SDK 50+).
 */
import { router } from 'expo-router';

export function useNavigationReset() {
  return function resetToRoot() {
    router.replace('/');
  };
}
