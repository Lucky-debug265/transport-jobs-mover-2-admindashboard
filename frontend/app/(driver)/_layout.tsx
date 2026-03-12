import { Stack } from 'expo-router';

export default function DriverLayout() {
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
    </Stack>
  );
}
