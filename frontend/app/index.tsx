import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  Dimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../src/constants/theme';
import { Button } from '../src/components/Button';

const { width } = Dimensions.get('window');

const STEPS = [
  {
    icon: 'edit-3',
    title: 'Post Your Job',
    description: 'Describe what you need moved, set pickup and drop-off locations',
  },
  {
    icon: 'list',
    title: 'Get Multiple Quotes',
    description: 'Compare prices from verified drivers near you',
  },
  {
    icon: 'credit-card',
    title: 'Pay & Move',
    description: 'Pay securely and track your delivery',
  },
];

export default function LandingPage() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <ScrollView style={styles.container} bounces={false}>
      {/* Hero Section */}
      <View style={[styles.hero, { paddingTop: insets.top + 20 }]}>
        <View style={styles.logoContainer}>
          <Feather name="truck" size={40} color={COLORS.white} />
          <Text style={styles.logoText}>Mover</Text>
        </View>
        <Text style={styles.heroTitle}>Move Anything,{"\n"}Anywhere</Text>
        <Text style={styles.heroSubtitle}>
          Connect with verified drivers for rubble removal, furniture moving, and more
        </Text>
        <View style={styles.heroButtons}>
          <Button
            title="Get Started"
            onPress={() => router.push('/(auth)/register')}
            style={styles.getStartedBtn}
            textStyle={{ color: COLORS.primary }}
          />
          <Button
            title="I'm a Driver"
            variant="outline"
            onPress={() => router.push('/(auth)/register')}
            style={styles.driverBtn}
            textStyle={{ color: COLORS.white }}
          />
        </View>
      </View>

      {/* How It Works */}
      <View style={styles.howItWorks}>
        <Text style={styles.sectionTitle}>How It Works</Text>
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
        <Text style={styles.sectionTitle}>Our Services</Text>
        <View style={styles.servicesGrid}>
          {[
            { icon: 'trash-2', label: 'Rubble Removal' },
            { icon: 'home', label: 'Furniture Moving' },
            { icon: 'map', label: 'Long Distance' },
            { icon: 'box', label: 'Boxes' },
            { icon: 'tool', label: 'Construction' },
            { icon: 'briefcase', label: 'Office Equipment' },
            { icon: 'users', label: 'People Transport' },
            { icon: 'package', label: 'Other' },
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
          {[
            { icon: 'truck', label: 'Van' },
            { icon: 'truck', label: 'Truck' },
            { icon: 'truck', label: 'Bus' },
            { icon: 'truck', label: 'Small Vehicle' },
          ].map((vehicle, index) => (
            <View key={index} style={styles.vehicleCard}>
              <Feather name={vehicle.icon as any} size={32} color={COLORS.primary} />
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

      {/* Admin Access */}
      <TouchableOpacity
        style={styles.adminLink}
        onPress={() => router.push('/(auth)/admin-login')}
      >
        <Text style={styles.adminLinkText}>Admin Access</Text>
      </TouchableOpacity>

      {/* Footer */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.footerLogo}>
          <Feather name="truck" size={24} color={COLORS.primary} />
          <Text style={styles.footerLogoText}>Mover</Text>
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
  },
  logoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 32,
  },
  logoText: {
    fontSize: 32,
    fontWeight: 'bold',
    color: COLORS.white,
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
    flexDirection: 'row',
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
    gap: 12,
  },
  serviceItem: {
    width: (width - 60) / 4,
    alignItems: 'center',
    padding: 12,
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
  footerLogoText: {
    fontSize: 20,
    fontWeight: 'bold',
    color: COLORS.primary,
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
