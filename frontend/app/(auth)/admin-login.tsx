import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Logo } from '../../src/components/Logo';
import { COLORS } from '../../src/constants/theme';
import { Input } from '../../src/components/Input';
import { Button } from '../../src/components/Button';
import { useAuthStore } from '../../src/store/authStore';

export default function AdminLoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const adminLogin = useAuthStore((state) => state.adminLogin);
  
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async () => {
    setError('');
    if (!email || !password) {
      setError('Please enter your admin email and password.');
      return;
    }

    setLoading(true);
    try {
      const result: any = await adminLogin(email, password);
      // Backend forces password change every 90 days. When expired the
      // login response carries `must_change_password + password_change_token`
      // instead of a full session — route the admin through the change screen.
      if (result?.must_change_password) {
        router.replace({
          pathname: '/(auth)/admin-change-password',
          params: {
            change_token: result.password_change_token,
            admin_id: result.admin?.id,
            email: result.admin?.email,
          },
        });
        return;
      }
      router.replace('/(admin)/dashboard');
    } catch (error: any) {
      setError(error.response?.data?.detail || 'Invalid credentials');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView 
      style={styles.container} 
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView 
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 20 }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <View style={styles.logoContainer}>
            <Logo color={COLORS.primary} size="lg" />
          </View>
          <Text style={styles.title}>Mover Admin</Text>
          <Text style={styles.subtitle}>Sign in to manage the platform</Text>
          <View style={styles.notice}>
            <Feather name="shield" size={14} color={COLORS.gray} />
            <Text style={styles.noticeText}>Restricted to Mover administrators</Text>
          </View>
        </View>

        <View style={styles.form}>
          <Input
            label="Admin Email"
            placeholder="Enter admin email"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            leftIcon="mail"
            testID="admin-login-email"
          />

          <Input
            label="Password"
            placeholder="Enter your password"
            value={password}
            onChangeText={setPassword}
            isPassword
            leftIcon="lock"
            testID="admin-login-password"
          />

          {!!error && (
            <View style={styles.errorBox} testID="admin-login-error">
              <Feather name="alert-circle" size={16} color={COLORS.danger} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          <Button
            title="Sign In as Admin"
            onPress={handleLogin}
            loading={loading}
            style={styles.loginButton}
            testID="admin-login-submit"
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.white,
  },
  content: {
    flexGrow: 1,
    padding: 24,
  },
  header: {
    marginTop: 24,
    marginBottom: 32,
    alignItems: 'center',
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
  },
  noticeText: {
    fontSize: 13,
    color: COLORS.gray,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.danger + '15',
    borderRadius: 8,
    padding: 12,
    marginBottom: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 14,
    color: COLORS.danger,
  },
  logoContainer: {
    marginBottom: 24,
  },
  logoImage: {
    width: 140,
    height: 44,
    borderRadius: 6,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: COLORS.black,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    color: COLORS.gray,
  },
  form: {
    flex: 1,
  },
  loginButton: {
    marginTop: 8,
    backgroundColor: COLORS.secondary,
  },
});
