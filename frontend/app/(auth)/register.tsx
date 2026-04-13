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
  Image,
  Modal,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Input } from '../../src/components/Input';
import { Button } from '../../src/components/Button';
import { Dropdown } from '../../src/components/Dropdown';
import { useAuthStore } from '../../src/store/authStore';
import { dataAPI } from '../../src/services/api';

export default function RegisterScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const register = useAuthStore((state) => state.register);
  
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
  const [countries, setCountries] = useState<any>({});
  const [provinces, setProvinces] = useState<string[]>([]);

  useEffect(() => {
    loadCountries();
  }, []);

  useEffect(() => {
    if (formData.country && countries[formData.country]) {
      setProvinces(countries[formData.country].provinces);
      setFormData(prev => ({ ...prev, province: '' }));
    }
  }, [formData.country]);

  const loadCountries = async () => {
    try {
      const response = await dataAPI.getCountries();
      setCountries(response.data.data);
    } catch (error) {
      console.error('Error loading countries:', error);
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
      await register({
        ...formData,
        user_type: userType,
        terms_accepted: termsAccepted,
      });
      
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
      <View style={[styles.container, { paddingTop: insets.top + 20 }]}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
          <Feather name="arrow-left" size={24} color={COLORS.black} />
        </TouchableOpacity>

        <View style={styles.header}>
          <View style={styles.logoContainer}>
            <Image
              source={require('../../assets/mover-logo.png')}
              style={styles.logoImage}
              resizeMode="contain"
            />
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
            <Text style={styles.typeTitle}>I'm a driver</Text>
            <Text style={styles.typeDesc}>Find jobs and earn money moving things</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView 
      style={styles.container} 
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView 
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 20 }]}
        keyboardShouldPersistTaps="handled"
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
      </ScrollView>

      {/* Terms Modal */}
      <Modal visible={showTerms} animationType="slide">
        <View style={[styles.termsModal, { paddingTop: insets.top + 20 }]}>
          <View style={styles.termsHeader}>
            <Text style={styles.termsTitle}>Terms & Conditions</Text>
            <TouchableOpacity onPress={() => setShowTerms(false)}>
              <Feather name="x" size={24} color={COLORS.black} />
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.termsContent}>
            <Text style={styles.termsBody}>
              Welcome to Mover! By using our platform, you agree to the following terms:\n\n
              1. SERVICE AGREEMENT\n
              Mover connects users who need moving services with independent drivers. We act as an intermediary and are not responsible for the actual moving services.\n\n
              2. USER RESPONSIBILITIES\n
              - Provide accurate job details\n
              - Ensure items are properly packed\n
              - Be present at pickup and drop-off\n
              - Pay for accepted quotes promptly\n\n
              3. DRIVER RESPONSIBILITIES\n
              - Maintain valid licenses and permits\n
              - Arrive on time for scheduled jobs\n
              - Handle items with care\n
              - Maintain proper insurance\n\n
              4. PAYMENTS\n
              - 8% commission is charged on all completed jobs\n
              - Payments are held until job completion\n
              - Refunds are processed within 7-14 business days\n\n
              5. CANCELLATIONS\n
              - Users can cancel pending jobs without penalty\n
              - Late cancellations may incur fees\n\n
              6. DISPUTES\n
              - Report issues within 24 hours\n
              - We will mediate disputes fairly\n\n
              7. PRIVACY\n
              - We protect your personal information\n
              - Driver details shared only after payment\n\n
              By continuing, you accept these terms.
            </Text>
          </ScrollView>
          <Button
            title="I Accept"
            onPress={() => {
              setTermsAccepted(true);
              setShowTerms(false);
            }}
            style={styles.acceptButton}
          />
        </View>
      </Modal>
    </KeyboardAvoidingView>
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
