import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Modal,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { COUNTRIES_FALLBACK } from '../../src/constants/countries';
import { Input } from '../../src/components/Input';
import { Button } from '../../src/components/Button';
import { Dropdown } from '../../src/components/Dropdown';
import { useAuthStore } from '../../src/store/authStore';
import { authAPI, dataAPI } from '../../src/services/api';
import { DRIVER_TERMS, CUSTOMER_TERMS } from '../../src/constants/legal';
import { showAlert } from '../../src/utils/alert';

type Role = 'user' | 'driver';

export default function GoogleCompleteScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const setSession = useAuthStore((s) => s.setSession);
  const params = useLocalSearchParams<{
    ticket: string;
    email: string;
    full_name: string;
    surname: string;
    user_type: string;
  }>();

  const initialRole = params.user_type === 'user' || params.user_type === 'driver' ? params.user_type : null;
  const [userType, setUserType] = useState<Role | null>(initialRole);
  const [form, setForm] = useState({
    full_name: params.full_name || '',
    surname: params.surname || '',
    physical_address: '',
    country: '',
    province: '',
    phone: '',
  });
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [countries, setCountries] = useState<Record<string, any>>(() => COUNTRIES_FALLBACK);

  useEffect(() => {
    dataAPI
      .getCountries()
      .then((res) => {
        const fresh = res?.data?.data;
        if (fresh && typeof fresh === 'object' && Object.keys(fresh).length > 0) setCountries(fresh);
      })
      .catch(() => {});
  }, []);

  const provinces: string[] = (form.country && countries[form.country]?.provinces) || [];

  const update = (key: keyof typeof form, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value, ...(key === 'country' ? { province: '' } : {}) }));

  const handleSubmit = async () => {
    if (!form.full_name.trim() || !form.surname.trim() || !form.physical_address.trim() || !form.country || !form.province) {
      showAlert('Error', 'Please fill in all required fields');
      return;
    }
    if (!termsAccepted) {
      showAlert('Error', 'Please accept the terms and conditions');
      return;
    }
    setLoading(true);
    try {
      const res = await authAPI.googleComplete({
        signup_ticket: params.ticket,
        user_type: userType,
        ...form,
        phone: form.phone.trim() || null,
        terms_accepted: true,
      });
      await setSession(res.data.token, res.data.user);
      router.replace(userType === 'driver' ? '/(driver)/dashboard' : '/(user)/dashboard');
    } catch (error: any) {
      const detail = error?.response?.data?.detail;
      const msg = typeof detail === 'string' ? detail : 'Please try again';
      showAlert('Sign-up Failed', msg);
      if (error?.response?.status === 401) router.replace('/(auth)/login');
    } finally {
      setLoading(false);
    }
  };

  if (!params.ticket) {
    return (
      <View style={[styles.container, styles.center, { paddingTop: insets.top + 20 }]}>
        <Text style={styles.subtitle}>This sign-up link has expired.</Text>
        <Button title="Back to Sign In" onPress={() => router.replace('/(auth)/login')} style={styles.submit} />
      </View>
    );
  }

  if (!userType) {
    return (
      <ScrollView
        style={styles.container}
        contentContainerStyle={{ paddingTop: insets.top + 20, paddingBottom: insets.bottom + 32 }}
      >
        <TouchableOpacity style={styles.backButton} onPress={() => router.replace('/(auth)/login')}>
          <Feather name="arrow-left" size={24} color={COLORS.black} />
        </TouchableOpacity>
        <Text style={styles.title}>Almost there</Text>
        <Text style={styles.subtitle}>How will you use Mover with {params.email}?</Text>
        <View style={styles.typeSelection}>
          <TouchableOpacity testID="google-role-user" style={styles.typeCard} onPress={() => setUserType('user')}>
            <View style={styles.typeIcon}>
              <Feather name="user" size={36} color={COLORS.primary} />
            </View>
            <Text style={styles.typeTitle}>I need things moved</Text>
            <Text style={styles.typeDesc}>Post jobs and get quotes from drivers</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="google-role-driver" style={styles.typeCard} onPress={() => setUserType('driver')}>
            <View style={styles.typeIcon}>
              <Feather name="truck" size={36} color={COLORS.primary} />
            </View>
            <Text style={styles.typeTitle}>I&apos;m a driver</Text>
            <Text style={styles.typeDesc}>Find jobs and earn money moving things</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 20, paddingBottom: insets.bottom + 40 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => (initialRole ? router.replace('/(auth)/login') : setUserType(null))}
        >
          <Feather name="arrow-left" size={24} color={COLORS.black} />
        </TouchableOpacity>
        <Text style={styles.title}>{userType === 'driver' ? 'Finish driver sign-up' : 'Finish your account'}</Text>
        <Text style={styles.subtitle}>Signed in with Google as {params.email}</Text>

        <View style={styles.form}>
          <Input testID="google-full-name" label="Full Name" placeholder="Enter your first name" value={form.full_name}
            onChangeText={(t) => update('full_name', t)} leftIcon="user" />
          <Input testID="google-surname" label="Surname" placeholder="Enter your surname" value={form.surname}
            onChangeText={(t) => update('surname', t)} leftIcon="user" />
          <Input testID="google-address" label="Physical Address" placeholder="Enter your address" value={form.physical_address}
            onChangeText={(t) => update('physical_address', t)} leftIcon="map-pin" />
          <Dropdown label="Country" placeholder="Select your country" value={form.country}
            options={Object.keys(countries).map((c) => ({ label: c, value: c }))}
            onSelect={(v) => update('country', v)} />
          <Dropdown label="Province/State" placeholder="Select your province" value={form.province}
            options={provinces.map((p) => ({ label: p, value: p }))}
            onSelect={(v) => update('province', v)} />
          <Input testID="google-phone" label="Phone (optional)" placeholder="Enter your phone number" value={form.phone}
            onChangeText={(t) => update('phone', t)} keyboardType="phone-pad" leftIcon="phone" />

          <View style={styles.termsContainer}>
            <TouchableOpacity testID="google-terms-checkbox" style={styles.checkbox} onPress={() => setTermsAccepted(!termsAccepted)}>
              <Feather name={termsAccepted ? 'check-square' : 'square'} size={24}
                color={termsAccepted ? COLORS.primary : COLORS.gray} />
            </TouchableOpacity>
            <Text style={styles.termsText}>I agree to the </Text>
            <TouchableOpacity onPress={() => setShowTerms(true)}>
              <Text style={styles.termsLink}>Terms & Conditions</Text>
            </TouchableOpacity>
          </View>

          <Button testID="google-create-account" title="Create Account" onPress={handleSubmit} loading={loading} style={styles.submit} />
        </View>
      </ScrollView>

      <Modal visible={showTerms} animationType="slide" onRequestClose={() => setShowTerms(false)}>
        <View style={[styles.termsModal, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.termsHeader}>
            <Text style={styles.termsTitle}>
              {userType === 'driver' ? 'Driver Terms & Conditions' : 'Customer Terms & Conditions'}
            </Text>
            <TouchableOpacity onPress={() => setShowTerms(false)}>
              <Feather name="x" size={24} color={COLORS.black} />
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.flex}>
            <Text style={styles.termsBody}>{userType === 'driver' ? DRIVER_TERMS : CUSTOMER_TERMS}</Text>
          </ScrollView>
          <Button title="I Accept & Continue" onPress={() => { setTermsAccepted(true); setShowTerms(false); }}
            style={styles.submit} />
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.white, paddingHorizontal: 24 },
  center: { justifyContent: 'center', alignItems: 'center' },
  flex: { flex: 1 },
  backButton: { marginBottom: 20, minHeight: 44, justifyContent: 'center' },
  title: { fontSize: 28, fontWeight: 'bold', color: COLORS.black, marginBottom: 8 },
  subtitle: { fontSize: 15, color: COLORS.gray, marginBottom: 24 },
  typeSelection: { gap: 16 },
  typeCard: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radiusLg,
    padding: 24,
    alignItems: 'center',
  },
  typeIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.primaryLight + '30',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  typeTitle: { fontSize: 18, fontWeight: '600', color: COLORS.black, marginBottom: 6 },
  typeDesc: { fontSize: 14, color: COLORS.gray, textAlign: 'center' },
  form: { flex: 1 },
  termsContainer: { flexDirection: 'row', alignItems: 'center', marginBottom: 24, flexWrap: 'wrap' },
  checkbox: { marginRight: 8, minHeight: 44, justifyContent: 'center' },
  termsText: { fontSize: 14, color: COLORS.gray },
  termsLink: { fontSize: 14, color: COLORS.primary, fontWeight: '600' },
  submit: { marginTop: 8 },
  termsModal: { flex: 1, backgroundColor: COLORS.white, padding: 24 },
  termsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  termsTitle: { fontSize: 20, fontWeight: 'bold', color: COLORS.black, flex: 1 },
  termsBody: { fontSize: 14, color: COLORS.darkGray, lineHeight: 22 },
});
