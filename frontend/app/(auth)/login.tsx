import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Image,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Logo } from '../../src/components/Logo';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Input } from '../../src/components/Input';
import { Button } from '../../src/components/Button';
import { useAuthStore } from '../../src/store/authStore';
import { GoogleButton, OrDivider } from '../../src/components/GoogleButton';
import { signInWithGoogle, googleErrorMessage } from '../../src/services/googleAuth';
import { showAlert } from '../../src/utils/alert';

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const login = useAuthStore((state) => state.login);
  const adminLogin = useAuthStore((state) => state.adminLogin);
  
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const handleGoogle = async () => {
    setGoogleLoading(true);
    try {
      // Existing accounts keep their role; new ones choose it on the next screen.
      await signInWithGoogle(router, null);
    } catch (error) {
      showAlert('Google Sign-In', googleErrorMessage(error));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleLogin = async () => {
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedPassword = password.trim();
    
    if (!trimmedEmail || !trimmedPassword) {
      Alert.alert('Error', 'Please fill in all fields');
      return;
    }

    setLoading(true);
    try {
      // Regular user/driver login only. Admins must use the admin portal (reachable via triple-tap on the landing logo).
      await login(trimmedEmail, trimmedPassword);
      const user = useAuthStore.getState().user;
      if (user?.user_type === 'driver') {
        router.replace('/(driver)/dashboard');
      } else {
        router.replace('/(user)/dashboard');
      }
    } catch (error: any) {
      // The verify-email guard returns 403 with a structured detail. Detect
      // and route to the verification screen instead of showing an error.
      const detail = error.response?.data?.detail;
      const needsVerify =
        (typeof detail === 'object' && detail?.requires_email_verification) ||
        (typeof detail === 'string' && detail.toLowerCase().includes('verify your email'));
      if (needsVerify) {
        const targetEmail = (typeof detail === 'object' ? detail.email : null) || trimmedEmail;
        router.replace({ pathname: '/verify-email', params: { email: targetEmail } });
        return;
      }
      const errorMsg = typeof detail === 'string' ? detail : (detail?.message || '');
      // If the backend says this email is an admin, do NOT auto-route here.
      // Admins must sign in through the admin portal only.
      if (errorMsg.includes('admin account') || errorMsg.includes('Admin Login')) {
        Alert.alert(
          'Use Admin Portal',
          'Admin accounts must sign in through the admin portal.'
        );
      } else {
        Alert.alert('Login Failed', errorMsg || 'Invalid email or password. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAwareScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 20 }]}
      keyboardShouldPersistTaps="handled"
      enableOnAndroid
      extraScrollHeight={20}
      showsVerticalScrollIndicator={false}
    >
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
          <Feather name="arrow-left" size={24} color={COLORS.black} />
        </TouchableOpacity>

        <View style={styles.header}>
          <View style={styles.logoContainer}>
            <Logo color={COLORS.primary} size="lg" />
          </View>
          <Text style={styles.title}>Welcome Back</Text>
          <Text style={styles.subtitle}>Sign in to continue</Text>
        </View>

        <View style={styles.form}>
          <Input
            label="Email Address"
            placeholder="Enter your email"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            leftIcon="mail"
          />

          <Input
            label="Password"
            placeholder="Enter your password"
            value={password}
            onChangeText={setPassword}
            isPassword
            leftIcon="lock"
          />

          <TouchableOpacity
            style={styles.forgotBtn}
            onPress={() => router.push('/forgot-password')}
          >
            <Text style={styles.forgotText}>Forgot Password?</Text>
          </TouchableOpacity>

          <Button
            title="Sign In"
            onPress={handleLogin}
            loading={loading}
            style={styles.loginButton}
          />

          <OrDivider />
          <GoogleButton onPress={handleGoogle} loading={googleLoading} style={styles.googleButton} />

          <View style={styles.registerContainer}>
            <Text style={styles.registerText}>Don&apos;t have an account? </Text>
            <TouchableOpacity onPress={() => router.push('/(auth)/register')}>
              <Text style={styles.registerLink}>Sign Up</Text>
            </TouchableOpacity>
          </View>
        </View>
    </KeyboardAwareScrollView>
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
  backButton: {
    marginBottom: 20,
  },
  header: {
    marginBottom: 32,
  },
  logoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 24,
  },
  logoImage: {
    width: 140,
    height: 44,
    borderRadius: 6,
  },
  forgotBtn: {
    alignSelf: 'flex-end',
    marginBottom: 8,
    marginTop: -4,
  },
  forgotText: {
    fontSize: 13,
    color: COLORS.primary,
    fontWeight: '500',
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
  },
  googleButton: {
    marginBottom: 24,
  },
  registerContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  registerText: {
    color: COLORS.gray,
    fontSize: 14,
  },
  registerLink: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: '600',
  },
  adminLoginContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 24,
    gap: 6,
  },
  adminLoginText: {
    color: COLORS.gray,
    fontSize: 14,
  },
});
