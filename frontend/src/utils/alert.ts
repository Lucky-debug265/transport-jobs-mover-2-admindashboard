import { Alert, Platform } from 'react-native';

/** Alert.alert is a no-op on web — fall back to window.alert there. */
export function showAlert(title: string, message: string) {
  if (Platform.OS === 'web') window.alert(`${title}\n\n${message}`);
  else Alert.alert(title, message);
}
