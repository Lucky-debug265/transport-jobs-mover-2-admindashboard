import { Stack } from 'expo-router';

export default function AdminLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="dashboard" />
      <Stack.Screen name="users" />
      <Stack.Screen name="verified-drivers" />
      <Stack.Screen name="pending-drivers" />
      <Stack.Screen name="blocked-drivers" />
      <Stack.Screen name="withdrawals" />
      <Stack.Screen name="refunds" />
      <Stack.Screen name="accepted-quotes" />
      <Stack.Screen name="manage-admins" />
      <Stack.Screen name="late-reports" />
      <Stack.Screen name="suggestions" />
    </Stack>
  );
}
