import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Logo } from '../../src/components/Logo';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Input } from '../../src/components/Input';
import { Button } from '../../src/components/Button';
import { authAPI } from '../../src/services/api';
import { useAuthStore } from '../../src/store/authStore';

/**
 * Email verification screen.
 *
 * Flow:
 *  - User registers → backend creates account with email_verified=false and
 *    emails a 6-digit code from info@wheelymovers.org.
 *  - Frontend lands here with ?email=<email>&userType=<user|driver>.
 *  - User enters the code → POST /auth/verify-email → backend flips the
 *    flag, returns a token, sends the welcome email, and we route into the
 *    appropriate dashboard / verification screen.
 *  - "Resend code" hits POST /auth/resend-verification (rate-limited).
 */
export default function VerifyEmailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ email?: string; userType?: string }>();
  const initialEmail = (params.email || '').toString();
  const userType = (params.userType || '').toString();

  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0); // seconds remaining for resend

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(id);
  }, [cooldown]);

  const handleVerify = async () => {
    if (!email.trim()) {
      Alert.alert('Missing email', 'Please enter the email you registered with.');
      return;
    }
    const cleaned = code.replace(/\D/g, '');
    if (cleaned.length !== 6) {
      Alert.alert('Invalid code', 'Please enter the 6-digit code from your email.');
      return;
    }
    setLoading(true);
    try {
      const { data } = await authAPI.verifyEmail(email.trim().toLowerCase(), cleaned);
      const token = data?.token;
      const user = data?.user;
      if (token && user) {
        await AsyncStorage.setItem('token', token);
        await AsyncStorage.setItem('user', JSON.stringify(user));
        // Hydrate the zustand auth store so the rest of the app sees the
        // user immediately without an extra reload.
        useAuthStore.setState({ user, token, isAuthenticated: true });
      }
      Alert.alert('Email verified', 'Welcome to Mover! Your account is active.', [
        {
          text: 'Continue',
          onPress: () => {
            const ut = (user?.user_type || userType || 'user').toString();
            if (ut === 'driver') router.replace('/(driver)/dashboard');
            else router.replace('/(user)/dashboard');
          },
        },
      ]);
    } catch (err: any) {
      const detail = err.response?.data?.detail || 'Verification failed. Please check the code and try again.';
      Alert.alert('Verification failed', typeof detail === 'string' ? detail : 'Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (!email.trim()) {
      Alert.alert('Missing email', 'Please enter your email so we know where to send the code.');
      return;
    }
    if (cooldown > 0) return;
    setResending(true);
    try {
      await authAPI.resendVerification(email.trim().toLowerCase());
      setCooldown(60); // throttle resends client-side
      Alert.alert('Code sent', 'A new verification code is on its way. Check your inbox (and spam folder).');
    } catch (err: any) {
      const detail = err.response?.data?.detail;
      Alert.alert('Could not resend', (typeof detail === 'string' && detail) || 'Please try again in a moment.');
    } finally {
      setResending(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: COLORS.white }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[styles.container, { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.logoWrap}>
          <Logo size="lg" />
        </View>

        <View style={styles.iconWrap}>
          <Feather name="mail" size={36} color={COLORS.primary} />
        </View>

        <Text style={styles.title}>Verify your email</Text>
        <Text style={styles.subtitle}>
          We sent a 6-digit verification code to{'\n'}
          <Text style={styles.email}>{email || 'your inbox'}</Text>.
        </Text>

        <View style={styles.formRow}>
          <Input
            label="Email"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            editable={!loading}
          />
          <Input
            label="6-digit code"
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
            placeholder="123456"
            keyboardType="number-pad"
            maxLength={6}
            editable={!loading}
          />
        </View>

        <Button
          title={loading ? 'Verifying…' : 'Verify Email'}
          onPress={handleVerify}
          loading={loading}
          disabled={loading || code.length !== 6}
          icon={<Feather name="check-circle" size={18} color={COLORS.white} />}
        />

        <TouchableOpacity
          style={styles.resendBtn}
          onPress={handleResend}
          disabled={resending || cooldown > 0}
          activeOpacity={0.7}
        >
          <Feather name="refresh-cw" size={14} color={cooldown > 0 ? COLORS.gray : COLORS.primary} />
          <Text style={[styles.resendText, cooldown > 0 && styles.resendTextDisabled]}>
            {cooldown > 0 ? `Resend in ${cooldown}s` : resending ? 'Sending…' : "Didn't get the code? Resend"}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.backBtn} onPress={() => router.replace('/(auth)/login')}>
          <Feather name="arrow-left" size={14} color={COLORS.darkGray} />
          <Text style={styles.backText}>Back to sign in</Text>
        </TouchableOpacity>

        <View style={styles.helpBox}>
          <Feather name="info" size={14} color={COLORS.info} />
          <Text style={styles.helpText}>
            The code expires in 24 hours. If you registered with a different
            email, edit the address above and request a new code.
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: 22 },
  logoWrap: { alignItems: 'center', marginBottom: 18 },
  iconWrap: {
    alignSelf: 'center',
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.primary + '12',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.black,
    textAlign: 'center',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 13,
    color: COLORS.darkGray,
    textAlign: 'center',
    marginBottom: 22,
    lineHeight: 20,
  },
  email: { fontWeight: '700', color: COLORS.primary },
  formRow: { gap: 4, marginBottom: 18 },
  resendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 14,
    paddingVertical: 10,
  },
  resendText: { color: COLORS.primary, fontWeight: '600', fontSize: 13 },
  resendTextDisabled: { color: COLORS.gray, fontWeight: '500' },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
  },
  backText: { color: COLORS.darkGray, fontSize: 12 },
  helpBox: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: COLORS.info + '10',
    borderRadius: SIZES.radius,
    padding: 12,
    marginTop: 22,
  },
  helpText: { flex: 1, color: COLORS.darkGray, fontSize: 12, lineHeight: 17 },
});
