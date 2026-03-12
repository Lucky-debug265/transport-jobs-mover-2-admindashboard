import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS } from '../src/constants/theme';
import { Header } from '../src/components/Header';

export default function PrivacyScreen() {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.container}>
      <Header title="Privacy Policy" showBack />
      <ScrollView style={styles.content} contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
        <Text style={styles.updated}>Last updated: January 2025</Text>
        
        <Text style={styles.heading}>1. Information We Collect</Text>
        <Text style={styles.body}>We collect personal information you provide during registration: full name, surname, email address, physical address, country, and province. For drivers, we additionally collect vehicle information, identification documents, and banking details.</Text>
        
        <Text style={styles.heading}>2. How We Use Your Information</Text>
        <Text style={styles.body}>Your information is used to: provide and improve our services, match users with nearby drivers, process payments, send notifications about your jobs and account, and comply with legal obligations.</Text>
        
        <Text style={styles.heading}>3. Information Sharing</Text>
        <Text style={styles.body}>We share limited information between matched users and drivers (name, vehicle details, contact information) only after payment is confirmed. We do not sell your personal information to third parties.</Text>
        
        <Text style={styles.heading}>4. Payment Security</Text>
        <Text style={styles.body}>Payment processing is handled by Paystack, a PCI-DSS compliant payment gateway. We do not store your full credit card details on our servers.</Text>
        
        <Text style={styles.heading}>5. Data Retention</Text>
        <Text style={styles.body}>We retain your data for as long as your account is active. You may request account deletion by contacting support. Some data may be retained as required by law.</Text>
        
        <Text style={styles.heading}>6. Cookies & Tracking</Text>
        <Text style={styles.body}>We use standard analytics to improve our services. Location data is collected only when you actively use location features within the app.</Text>
        
        <Text style={styles.heading}>7. Your Rights</Text>
        <Text style={styles.body}>You have the right to access, correct, or delete your personal data. You may also opt out of non-essential communications. Contact us at moverinfo1@gmail.com for any privacy-related requests.</Text>
        
        <Text style={styles.heading}>8. Security</Text>
        <Text style={styles.body}>We implement industry-standard security measures including encryption, secure authentication, and regular security assessments to protect your data.</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { flex: 1, padding: 20 },
  updated: { fontSize: 13, color: COLORS.gray, marginBottom: 20 },
  heading: { fontSize: 17, fontWeight: '700', color: COLORS.black, marginTop: 20, marginBottom: 8 },
  body: { fontSize: 15, color: COLORS.darkGray, lineHeight: 24 },
});
