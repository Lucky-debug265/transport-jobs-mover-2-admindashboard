import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Image,
  Modal,
  ScrollView,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Logo } from '../../src/components/Logo';
import { COLORS, SIZES } from '../../src/constants/theme';
import { COUNTRIES_FALLBACK } from '../../src/constants/countries';
import { Input } from '../../src/components/Input';
import { Button } from '../../src/components/Button';
import { Dropdown } from '../../src/components/Dropdown';
import { useAuthStore } from '../../src/store/authStore';
import { dataAPI } from '../../src/services/api';
import { DRIVER_TERMS, CUSTOMER_TERMS } from '../../src/constants/legal';
import { GoogleButton, OrDivider } from '../../src/components/GoogleButton';
import { signInWithGoogle, googleErrorMessage } from '../../src/services/googleAuth';
import { showAlert } from '../../src/utils/alert';

export default function RegisterScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const register = useAuthStore((state) => state.register);
  const [googleLoading, setGoogleLoading] = useState(false);

  const handleGoogle = async () => {
    setGoogleLoading(true);
    try {
      await signInWithGoogle(router, userType);
    } catch (error) {
      showAlert('Google Sign-In', googleErrorMessage(error));
    } finally {
      setGoogleLoading(false);
    }
  };
  
  const [userType, setUserType] = useState<'user' | 'driver' | null>(null);
  const [formData, setFormData] = useState({
    full_name: '',
    surname: '',
    email: '',
    physical_address: '',
    country: '',
    province: '',
    password: '',
    confirmPassword: '',
  });
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  // Seed with the local fallback so the dropdowns are populated IMMEDIATELY
  // on first render — even before (and even if) the /api/countries call
  // succeeds. This is what makes the register page usable on the live app
  // when the backend request is slow, blocked by CORS, or returns nothing.
  const [countries, setCountries] = useState<Record<string, any>>(
    () => COUNTRIES_FALLBACK,
  );
  const [provinces, setProvinces] = useState<string[]>([]);

  useEffect(() => {
    loadCountries();
  }, []);

  useEffect(() => {
    if (formData.country && countries[formData.country]) {
      setProvinces(countries[formData.country].provinces);
      setFormData(prev => ({ ...prev, province: '' }));
    }
  }, [formData.country, countries]);

  const loadCountries = async () => {
    try {
      const response = await dataAPI.getCountries();
      // Backend returns { countries: [...], data: { <name>: {...} } }. Only
      // overwrite the fallback if the API actually returned a non-empty
      // object — otherwise a partial / erroring response would wipe the
      // dropdown clean, which was the original bug on the live app.
      const fresh = response?.data?.data;
      if (fresh && typeof fresh === 'object' && Object.keys(fresh).length > 0) {
        setCountries(fresh);
      }
    } catch (error) {
      // Silently keep the bundled fallback — the user can still complete
      // registration even when the network / backend is unreachable.
      console.warn('Countries API unreachable, using bundled fallback:', error);
    }
  };

  const handleRegister = async () => {
    if (!userType) {
      Alert.alert('Error', 'Please select whether you are a user or driver');
      return;
    }

    if (!formData.full_name || !formData.surname || !formData.email || 
        !formData.physical_address || !formData.country || !formData.province || 
        !formData.password) {
      Alert.alert('Error', 'Please fill in all required fields');
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      Alert.alert('Error', 'Passwords do not match');
      return;
    }

    if (!termsAccepted) {
      Alert.alert('Error', 'Please accept the terms and conditions');
      return;
    }

    setLoading(true);
    try {
      const result = await register({
        ...formData,
        user_type: userType,
        terms_accepted: termsAccepted,
      });

      // New flow: backend requires email verification before issuing a token.
      if (result && result.requires_email_verification) {
        router.replace({
          pathname: '/verify-email',
          params: { email: result.email, userType },
        });
        return;
      }

      // Legacy fallback — if a token was issued, send the user straight in.
      if (userType === 'driver') {
        router.replace('/(driver)/verification');
      } else {
        router.replace('/(user)/dashboard');
      }
    } catch (error: any) {
      Alert.alert('Registration Failed', error.response?.data?.detail || 'Please try again');
    } finally {
      setLoading(false);
    }
  };

  const countryOptions = Object.keys(countries).map(c => ({ label: c, value: c }));
  const provinceOptions = provinces.map(p => ({ label: p, value: p }));

  if (!userType) {
    return (
      // Wrapped in a ScrollView so on smaller phones (e.g. iPhone SE / phones
      // with tall system chrome) the "I'm a driver" card doesn't get clipped
      // at the bottom of the screen.
      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.roleSelectContent,
          { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 32 },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
          <Feather name="arrow-left" size={24} color={COLORS.black} />
        </TouchableOpacity>

        <View style={styles.header}>
          <View style={styles.logoContainer}>
            <Logo color={COLORS.primary} size="lg" />
          </View>
          <Text style={styles.title}>Join Mover</Text>
          <Text style={styles.subtitle}>Choose how you want to use Mover</Text>
        </View>

        <View style={styles.typeSelection}>
          <TouchableOpacity
            style={styles.typeCard}
            onPress={() => setUserType('user')}
          >
            <View style={styles.typeIcon}>
              <Feather name="user" size={40} color={COLORS.primary} />
            </View>
            <Text style={styles.typeTitle}>I need things moved</Text>
            <Text style={styles.typeDesc}>Post jobs and get quotes from drivers</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.typeCard}
            onPress={() => setUserType('driver')}
          >
            <View style={styles.typeIcon}>
              <Feather name="truck" size={40} color={COLORS.primary} />
            </View>
            <Text style={styles.typeTitle}>I&apos;m a driver</Text>
            <Text style={styles.typeDesc}>Find jobs and earn money moving things</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    );
  }

  return (
    <View style={styles.container}>
      <KeyboardAwareScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 20 }]}
        keyboardShouldPersistTaps="handled"
        enableOnAndroid
        extraScrollHeight={20}
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity style={styles.backButton} onPress={() => setUserType(null)}>
          <Feather name="arrow-left" size={24} color={COLORS.black} />
        </TouchableOpacity>

        <View style={styles.header}>
          <Text style={styles.title}>
            {userType === 'driver' ? 'Driver Registration' : 'User Registration'}
          </Text>
          <Text style={styles.subtitle}>Create your account to get started</Text>
        </View>

        <GoogleButton onPress={handleGoogle} loading={googleLoading} />
        <OrDivider />

        <View style={styles.form}>
          <Input
            label="Full Name"
            placeholder="Enter your first name"
            value={formData.full_name}
            onChangeText={(text) => setFormData({ ...formData, full_name: text })}
            leftIcon="user"
          />

          <Input
            label="Surname"
            placeholder="Enter your surname"
            value={formData.surname}
            onChangeText={(text) => setFormData({ ...formData, surname: text })}
            leftIcon="user"
          />

          <Input
            label="Email Address"
            placeholder="Enter your email"
            value={formData.email}
            onChangeText={(text) => setFormData({ ...formData, email: text })}
            keyboardType="email-address"
            autoCapitalize="none"
            leftIcon="mail"
          />

          <Input
            label="Physical Address"
            placeholder="Enter your address"
            value={formData.physical_address}
            onChangeText={(text) => setFormData({ ...formData, physical_address: text })}
            leftIcon="map-pin"
          />

          <Dropdown
            label="Country"
            placeholder="Select your country"
            value={formData.country}
            options={countryOptions}
            onSelect={(value) => setFormData({ ...formData, country: value })}
          />

          <Dropdown
            label="Province/State"
            placeholder="Select your province"
            value={formData.province}
            options={provinceOptions}
            onSelect={(value) => setFormData({ ...formData, province: value })}
          />

          <Input
            label="Password"
            placeholder="Create a password"
            value={formData.password}
            onChangeText={(text) => setFormData({ ...formData, password: text })}
            isPassword
            leftIcon="lock"
          />

          <Input
            label="Confirm Password"
            placeholder="Confirm your password"
            value={formData.confirmPassword}
            onChangeText={(text) => setFormData({ ...formData, confirmPassword: text })}
            isPassword
            leftIcon="lock"
          />

          <View style={styles.termsContainer}>
            <TouchableOpacity
              style={styles.checkbox}
              onPress={() => setTermsAccepted(!termsAccepted)}
            >
              {termsAccepted ? (
                <Feather name="check-square" size={24} color={COLORS.primary} />
              ) : (
                <Feather name="square" size={24} color={COLORS.gray} />
              )}
            </TouchableOpacity>
            <Text style={styles.termsText}>I agree to the </Text>
            <TouchableOpacity onPress={() => setShowTerms(true)}>
              <Text style={styles.termsLink}>Terms & Conditions</Text>
            </TouchableOpacity>
          </View>

          <Button
            title="Create Account"
            onPress={handleRegister}
            loading={loading}
            style={styles.registerButton}
          />

          <View style={styles.loginContainer}>
            <Text style={styles.loginText}>Already have an account? </Text>
            <TouchableOpacity onPress={() => router.push('/(auth)/login')}>
              <Text style={styles.loginLink}>Sign In</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAwareScrollView>

      {/* Terms Modal */}
      <Modal visible={showTerms} animationType="slide">
        <View style={[styles.termsModal, { paddingTop: insets.top + 20 }]}>
          <View style={styles.termsHeader}>
            <Text style={styles.termsTitle}>
              {userType === 'driver' ? 'Driver Terms & Conditions' : 'Customer Terms & Conditions'}
            </Text>
            <TouchableOpacity onPress={() => setShowTerms(false)}>
              <Feather name="x" size={24} color={COLORS.black} />
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.termsContent}>
            <Text style={styles.termsBody}>
              {userType === 'driver' ? DRIVER_TERMS : CUSTOMER_TERMS}
            </Text>
          </ScrollView>
          <Button
            title="I Accept & Continue"
            onPress={() => {
              setTermsAccepted(true);
              setShowTerms(false);
            }}
            style={styles.acceptButton}
          />
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.white,
    padding: 24,
  },
  content: {
    flexGrow: 1,
    padding: 24,
    paddingHorizontal: 0,
  },
  // Content style for the role-selection ScrollView. `flexGrow: 1` keeps the
  // layout looking full-height on tall phones while still allowing scroll on
  // short phones where the two cards otherwise overflow.
  roleSelectContent: {
    flexGrow: 1,
    paddingHorizontal: 0,
    paddingBottom: 32,
  },
  backButton: {
    marginBottom: 20,
  },
  header: {
    marginBottom: 24,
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
  typeSelection: {
    flex: 1,
    gap: 16,
  },
  typeCard: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radiusLg,
    padding: 24,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  typeIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.primaryLight + '30',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  typeTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 8,
  },
  typeDesc: {
    fontSize: 14,
    color: COLORS.gray,
    textAlign: 'center',
  },
  form: {
    flex: 1,
  },
  termsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 24,
  },
  checkbox: {
    marginRight: 8,
  },
  termsText: {
    fontSize: 14,
    color: COLORS.gray,
  },
  termsLink: {
    fontSize: 14,
    color: COLORS.primary,
    fontWeight: '600',
  },
  registerButton: {
    marginBottom: 24,
  },
  loginContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    paddingBottom: 40,
  },
  loginText: {
    color: COLORS.gray,
    fontSize: 14,
  },
  loginLink: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: '600',
  },
  termsModal: {
    flex: 1,
    backgroundColor: COLORS.white,
    padding: 24,
  },
  termsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  termsTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: COLORS.black,
  },
  termsContent: {
    flex: 1,
  },
  termsBody: {
    fontSize: 14,
    color: COLORS.darkGray,
    lineHeight: 22,
  },
  acceptButton: {
    marginTop: 16,
  },
});
