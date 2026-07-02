/**
 * Admin change-password screen.
 *
 * Reachable in two ways:
 * 1. Forced flow — admin's password has expired (>90 days). `admin-login.tsx`
 *    routes here with the `change_token` + `admin_id` + `email` params.
 *    The screen has NO back button (must complete change to proceed).
 * 2. Self-service (future) — an authenticated admin can navigate here to
 *    rotate their password proactively.
 *
 * After a successful change, we call `useAuthStore.setState(...)` to hydrate
 * the full admin session and route to /(admin)/dashboard.
 */
import React, { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ActivityIndicator,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '../../src/services/api';
import { useAuthStore } from '../../src/store/authStore';
import { COLORS } from '../../src/constants/theme';

export default function AdminChangePasswordScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    change_token?: string;
    admin_id?: string;
    email?: string;
  }>();
  const isForced = Boolean(params.change_token);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    if (!currentPassword || !newPassword) {
      Alert.alert('Missing fields', 'Please fill in every field.');
      return;
    }
    if (newPassword.length < 10) {
      Alert.alert('Weak password', 'Use at least 10 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Mismatch', "The two new-password fields don't match.");
      return;
    }
    if (newPassword === currentPassword) {
      Alert.alert(
        'Same password',
        'Please choose a password different from the current one.',
      );
      return;
    }

    setLoading(true);
    try {
      const payload: any = {
        current_password: currentPassword,
        new_password: newPassword,
      };
      if (isForced) {
        payload.change_token = params.change_token;
        payload.admin_id = params.admin_id;
      }
      const { data } = await api.post('/auth/admin/change-password', payload);

      // Hydrate the full admin session in AsyncStorage + Zustand.
      await AsyncStorage.setItem('adminToken', data.token);
      await AsyncStorage.setItem('admin', JSON.stringify(data.admin));
      const adminUser = {
        id: data.admin.id,
        email: data.admin.email,
        full_name: data.admin.email?.split('@')[0] || 'Admin',
        user_type: 'admin' as const,
        is_verified: true,
        verification_status: 'verified',
        country: 'ZA',
        province: '',
        currency: 'ZAR',
        currency_symbol: 'R',
        role: data.admin.role,
      };
      useAuthStore.setState({
        user: adminUser as any,
        token: data.token,
        isAuthenticated: true,
      });

      Alert.alert('Password changed', 'Your admin password has been updated.', [
        { text: 'OK', onPress: () => router.replace('/(admin)/dashboard') },
      ]);
    } catch (e: any) {
      Alert.alert(
        'Change failed',
        e.response?.data?.detail || 'Could not change password. Please try again.',
      );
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
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 32 }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.iconWrap}>
          <Feather name="shield" size={40} color={COLORS.primary} />
        </View>
        <Text style={styles.title}>
          {isForced ? 'Password expired' : 'Change admin password'}
        </Text>
        <Text style={styles.subtitle}>
          {isForced
            ? `Your Mover admin password has reached its 90-day rotation deadline. Please choose a new one to continue.${params.email ? `\n\nSigned in as: ${params.email}` : ''}`
            : 'Update the password on your Mover admin account. You will remain signed in.'}
        </Text>

        <View style={styles.field}>
          <Text style={styles.label}>Current password</Text>
          <TextInput
            style={styles.input}
            secureTextEntry
            autoCapitalize="none"
            value={currentPassword}
            onChangeText={setCurrentPassword}
            placeholder="Enter current password"
            placeholderTextColor={COLORS.gray}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>New password (min 10 chars)</Text>
          <TextInput
            style={styles.input}
            secureTextEntry
            autoCapitalize="none"
            value={newPassword}
            onChangeText={setNewPassword}
            placeholder="Enter new password"
            placeholderTextColor={COLORS.gray}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Confirm new password</Text>
          <TextInput
            style={styles.input}
            secureTextEntry
            autoCapitalize="none"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            placeholder="Re-enter new password"
            placeholderTextColor={COLORS.gray}
          />
        </View>

        <TouchableOpacity
          style={[styles.submitBtn, loading && { opacity: 0.6 }]}
          onPress={submit}
          disabled={loading}
          activeOpacity={0.85}
        >
          {loading ? (
            <ActivityIndicator color={COLORS.white} />
          ) : (
            <Text style={styles.submitBtnText}>Change password</Text>
          )}
        </TouchableOpacity>

        {!isForced && (
          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={() => router.back()}
            disabled={loading}
            activeOpacity={0.7}
          >
            <Text style={styles.secondaryBtnText}>Cancel</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.white },
  content: { padding: 24, paddingBottom: 64 },
  iconWrap: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: COLORS.primary + '15',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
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
    fontSize: 14,
    color: COLORS.gray,
    textAlign: 'center',
    marginBottom: 28,
    lineHeight: 20,
  },
  field: { marginBottom: 16 },
  label: {
    fontSize: 13,
    color: COLORS.black,
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    backgroundColor: COLORS.lightGray,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: COLORS.black,
  },
  submitBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 12,
  },
  submitBtnText: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtn: {
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 8,
  },
  secondaryBtnText: { color: COLORS.gray, fontSize: 14, fontWeight: '600' },
});
