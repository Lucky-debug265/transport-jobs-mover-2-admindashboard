import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Image,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Input } from '../../src/components/Input';
import { Button } from '../../src/components/Button';
import { authAPI } from '../../src/services/api';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [step, setStep] = useState<'email' | 'reset'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSendCode = async () => {
    if (!email.trim()) {
      Alert.alert('Error', 'Please enter your email address');
      return;
    }

    setLoading(true);
    try {
      await authAPI.forgotPassword(email.trim().toLowerCase());
      Alert.alert(
        'Code Sent',
        'If the email is registered, a 6-digit reset code has been sent. Please check your email.',
        [{ text: 'OK', onPress: () => setStep('reset') }]
      );
    } catch (error: any) {
      Alert.alert('Error', error.response?.data?.detail || 'Something went wrong');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!code.trim()) {
      Alert.alert('Error', 'Please enter the 6-digit reset code');
      return;
    }
    if (code.length !== 6) {
      Alert.alert('Error', 'Reset code must be 6 digits');
      return;
    }
    if (!newPassword) {
      Alert.alert('Error', 'Please enter a new password');
      return;
    }
    if (newPassword.length < 6) {
      Alert.alert('Error', 'Password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Error', 'Passwords do not match');
      return;
    }

    setLoading(true);
    try {
      const res = await authAPI.resetPassword(email.trim().toLowerCase(), code.trim(), newPassword);
      Alert.alert(
        'Password Reset',
        res.data.message || 'Your password has been reset successfully.',
        [{ text: 'Sign In', onPress: () => router.replace('/login') }]
      );
    } catch (error: any) {
      Alert.alert('Error', error.response?.data?.detail || 'Failed to reset password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView
          style={styles.content}
          contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 40 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Back Button */}
          <TouchableOpacity style={styles.backBtn} onPress={() => step === 'reset' ? setStep('email') : router.back()}>
            <Feather name="arrow-left" size={24} color={COLORS.black} />
          </TouchableOpacity>

          {/* Logo */}
          <View style={styles.logoContainer}>
            <Image
              source={require('../../assets/mover-logo.png')}
              style={styles.logoImage}
              resizeMode="contain"
            />
          </View>

          {step === 'email' ? (
            <>
              {/* Step 1: Enter Email */}
              <View style={styles.iconCircle}>
                <Feather name="mail" size={32} color={COLORS.primary} />
              </View>

              <Text style={styles.title}>Forgot Password?</Text>
              <Text style={styles.subtitle}>
                Enter your email address and we'll send you a 6-digit code to reset your password.
              </Text>

              <View style={styles.form}>
                <Input
                  label="Email Address"
                  placeholder="Enter your registered email"
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  leftIcon="mail"
                />

                <Button
                  title="Send Reset Code"
                  onPress={handleSendCode}
                  loading={loading}
                  style={styles.submitBtn}
                />
              </View>
            </>
          ) : (
            <>
              {/* Step 2: Enter Code + New Password */}
              <View style={styles.iconCircle}>
                <Feather name="lock" size={32} color={COLORS.primary} />
              </View>

              <Text style={styles.title}>Reset Password</Text>
              <Text style={styles.subtitle}>
                Enter the 6-digit code sent to {email} and set your new password.
              </Text>

              <View style={styles.form}>
                <Input
                  label="Reset Code"
                  placeholder="Enter 6-digit code"
                  value={code}
                  onChangeText={(text) => setCode(text.replace(/[^0-9]/g, '').slice(0, 6))}
                  keyboardType="numeric"
                  leftIcon="hash"
                />

                <Input
                  label="New Password"
                  placeholder="Enter new password"
                  value={newPassword}
                  onChangeText={setNewPassword}
                  isPassword
                  leftIcon="lock"
                />

                <Input
                  label="Confirm Password"
                  placeholder="Re-enter new password"
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  isPassword
                  leftIcon="lock"
                />

                <Button
                  title="Reset Password"
                  onPress={handleResetPassword}
                  loading={loading}
                  style={styles.submitBtn}
                />

                <TouchableOpacity style={styles.resendRow} onPress={handleSendCode} disabled={loading}>
                  <Feather name="refresh-cw" size={14} color={COLORS.primary} />
                  <Text style={styles.resendText}>Resend Code</Text>
                </TouchableOpacity>
              </View>
            </>
          )}

          {/* Back to Sign In */}
          <TouchableOpacity style={styles.signInLink} onPress={() => router.replace('/login')}>
            <Text style={styles.signInText}>
              Remember your password? <Text style={styles.signInBold}>Sign In</Text>
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 24,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  logoContainer: {
    alignItems: 'center',
    marginBottom: 24,
  },
  logoImage: {
    width: 140,
    height: 44,
    borderRadius: 6,
  },
  iconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.primary + '15',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 20,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: COLORS.black,
    textAlign: 'center',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    color: COLORS.gray,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 32,
    paddingHorizontal: 16,
  },
  form: {
    gap: 4,
  },
  submitBtn: {
    marginTop: 8,
  },
  resendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 16,
  },
  resendText: {
    fontSize: 14,
    color: COLORS.primary,
    fontWeight: '500',
  },
  signInLink: {
    alignItems: 'center',
    marginTop: 32,
  },
  signInText: {
    fontSize: 14,
    color: COLORS.gray,
  },
  signInBold: {
    color: COLORS.primary,
    fontWeight: '600',
  },
});
