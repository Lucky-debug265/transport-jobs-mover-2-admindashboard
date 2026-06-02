import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Dimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { Logo } from '../src/components/Logo';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES, VEHICLE_TYPES } from '../src/constants/theme';
import { Button } from '../src/components/Button';
import { LanguagePicker } from '../src/components/LanguagePicker';
import { useT } from '../src/store/languageStore';

const { width } = Dimensions.get('window');

export default function LandingPage() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useT();

  const STEPS = [
    { icon: 'edit-3', title: t('landing.step1Title'), description: t('landing.step1Desc') },
    { icon: 'list', title: t('landing.step2Title'), description: t('landing.step2Desc') },
    { icon: 'credit-card', title: t('landing.step3Title'), description: t('landing.step3Desc') },
  ];

  return (
    <ScrollView style={styles.container} bounces={false}>
      {/* Hero Section */}
      <View style={[styles.hero, { paddingTop: insets.top + 20 }]}>
        <View style={styles.langPicker}>
          <LanguagePicker compact />
        </View>
        <View style={styles.logoContainer}>
          <Logo
            color="#FFFFFF"
            size="xl"
            onTriplePress={() => router.push('/(auth)/admin-login')}
          />
        </View>
        <Text style={styles.heroTitle}>{t('landing.heroTitle')}</Text>
        <Text style={styles.heroSubtitle}>
          {t('landing.subtitle')}
        </Text>
        <View style={styles.heroButtons}>
          <Button
            title={t('landing.getStarted')}
            onPress={() => router.push('/(auth)/register')}
            style={styles.getStartedBtn}
            textStyle={{ color: COLORS.primary }}
          />
          <Button
            title={t('landing.signIn')}
            onPress={() => router.push('/(auth)/login')}
            style={styles.getStartedBtn}
            textStyle={{ color: COLORS.primary }}
          />
        </View>
      </View>

      {/* How It Works */}
      <View style={styles.howItWorks}>
        <Text style={styles.sectionTitle}>{t('landing.howItWorks')}</Text>
        {STEPS.map((step, index) => (
          <View key={index} style={styles.stepCard}>
            <View style={styles.stepNumber}>
              <Text style={styles.stepNumberText}>{index + 1}</Text>
            </View>
            <View style={styles.stepIconContainer}>
              <Feather name={step.icon as any} size={28} color={COLORS.primary} />
            </View>
            <View style={styles.stepContent}>
              <Text style={styles.stepTitle}>{step.title}</Text>
              <Text style={styles.stepDescription}>{step.description}</Text>
            </View>
          </View>
        ))}
      </View>

      {/* Services */}
      <View style={styles.services}>
        <Text style={styles.sectionTitle}>{t('landing.ourServices')}</Text>
        <View style={styles.servicesGrid}>
          {[
            { icon: 'trash-2', label: t('landing.svcRubble') },
            { icon: 'home', label: t('landing.svcFurniture') },
            { icon: 'map', label: t('landing.svcLongDistance') },
            { icon: 'box', label: t('landing.svcBoxes') },
            { icon: 'tool', label: t('landing.svcConstruction') },
            { icon: 'briefcase', label: t('landing.svcOffice') },
            { icon: 'users', label: t('landing.svcPeople') },
            { icon: 'package', label: t('landing.svcOther') },
          ].map((service, index) => (
            <View key={index} style={styles.serviceItem}>
              <View style={styles.serviceIcon}>
                <Feather name={service.icon as any} size={24} color={COLORS.primary} />
              </View>
              <Text style={styles.serviceLabel}>{service.label}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* Vehicle Types */}
      <View style={styles.vehicles}>
        <Text style={styles.sectionTitle}>Vehicle Options</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {VEHICLE_TYPES.map((vehicle, index) => (
            <View key={index} style={styles.vehicleCard}>
              <MaterialCommunityIcons name={vehicle.mcIcon as any} size={32} color={COLORS.primary} />
              <Text style={styles.vehicleLabel}>{vehicle.label}</Text>
            </View>
          ))}
        </ScrollView>
      </View>

      {/* CTA */}
      <View style={styles.cta}>
        <Text style={styles.ctaTitle}>Ready to Move?</Text>
        <Text style={styles.ctaSubtitle}>Join thousands of happy customers</Text>
        <Button
          title="Sign Up Now"
          onPress={() => router.push('/(auth)/register')}
          style={styles.ctaButton}
        />
        <TouchableOpacity onPress={() => router.push('/(auth)/login')}>
          <Text style={styles.loginLink}>Already have an account? Login</Text>
        </TouchableOpacity>
      </View>

      {/* Admin access is reachable by triple-tapping the logo at the top */}

      {/* Footer */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.footerLogo}>
          <Logo color={COLORS.primary} size="md" />
        </View>
        <View style={styles.footerLinks}>
          <TouchableOpacity onPress={() => router.push('/terms')}>
            <Text style={styles.footerLink}>Terms & Conditions</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => router.push('/privacy')}>
            <Text style={styles.footerLink}>Privacy Policy</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => router.push('/refund-policy')}>
            <Text style={styles.footerLink}>Refund Policy</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.copyright}>© 2025 Mover. All rights reserved.</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.white,
  },
  hero: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 24,
    paddingBottom: 40,
    position: 'relative',
  },
  langPicker: {
    position: 'absolute',
    right: 16,
    top: 14,
    zIndex: 10,
  },
  logoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 32,
  },
  logoImage: {
    width: 160,
    height: 50,
    borderRadius: 8,
  },
  heroTitle: {
    fontSize: 36,
    fontWeight: 'bold',
    color: COLORS.white,
    marginBottom: 12,
  },
  heroSubtitle: {
    fontSize: 16,
    color: COLORS.white,
    opacity: 0.9,
    marginBottom: 24,
    lineHeight: 24,
  },
  heroButtons: {
    flexDirection: 'column',
    gap: 12,
  },
  getStartedBtn: {
    flex: 1,
    backgroundColor: COLORS.white,
  },
  driverBtn: {
    flex: 1,
    borderColor: COLORS.white,
  },
  howItWorks: {
    padding: 24,
  },
  sectionTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: COLORS.black,
    marginBottom: 20,
  },
  stepCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.background,
    padding: 16,
    borderRadius: SIZES.radiusLg,
    marginBottom: 12,
  },
  stepNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  stepNumberText: {
    color: COLORS.white,
    fontWeight: 'bold',
    fontSize: 14,
  },
  stepIconContainer: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.primaryLight + '30',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  stepContent: {
    flex: 1,
  },
  stepTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 4,
  },
  stepDescription: {
    fontSize: 13,
    color: COLORS.gray,
    lineHeight: 18,
  },
  services: {
    padding: 24,
    backgroundColor: COLORS.background,
  },
  servicesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 12,
  },
  serviceItem: {
    width: '23%',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 4,
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radius,
  },
  serviceIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.primaryLight + '30',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  serviceLabel: {
    fontSize: 11,
    color: COLORS.darkGray,
    textAlign: 'center',
  },
  vehicles: {
    padding: 24,
  },
  vehicleCard: {
    width: 120,
    height: 100,
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  vehicleLabel: {
    marginTop: 8,
    fontSize: 14,
    color: COLORS.darkGray,
    fontWeight: '500',
  },
  cta: {
    padding: 24,
    backgroundColor: COLORS.secondary,
    alignItems: 'center',
  },
  ctaTitle: {
    fontSize: 28,
    fontWeight: 'bold',
    color: COLORS.white,
    marginBottom: 8,
  },
  ctaSubtitle: {
    fontSize: 16,
    color: COLORS.white,
    opacity: 0.8,
    marginBottom: 24,
  },
  ctaButton: {
    width: '100%',
    marginBottom: 16,
  },
  loginLink: {
    color: COLORS.white,
    fontSize: 14,
  },
  adminLink: {
    alignItems: 'center',
    padding: 16,
  },
  adminLinkText: {
    color: COLORS.gray,
    fontSize: 14,
  },
  footer: {
    padding: 24,
    backgroundColor: COLORS.background,
    alignItems: 'center',
  },
  footerLogo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 16,
  },
  footerLogoImage: {
    width: 120,
    height: 40,
    borderRadius: 6,
  },
  footerLinks: {
    flexDirection: 'row',
    gap: 20,
    marginBottom: 16,
  },
  footerLink: {
    fontSize: 13,
    color: COLORS.gray,
  },
  copyright: {
    fontSize: 12,
    color: COLORS.gray,
  },
});
