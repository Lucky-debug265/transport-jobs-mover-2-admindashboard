import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS } from '../src/constants/theme';
import { Header } from '../src/components/Header';

export default function TermsScreen() {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.container}>
      <Header title="Terms & Conditions" showBack />
      <ScrollView style={styles.content} contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
        <Text style={styles.updated}>Last updated: January 2025</Text>
        
        <Text style={styles.heading}>1. Acceptance of Terms</Text>
        <Text style={styles.body}>By accessing or using the Mover mobile application, you agree to be bound by these Terms and Conditions. If you do not agree, please do not use our services.</Text>
        
        <Text style={styles.heading}>2. Services</Text>
        <Text style={styles.body}>Mover is a platform that connects users who need items moved with verified drivers. We facilitate the connection, payment processing, and communication between parties. Mover is not a moving company and does not directly provide moving services.</Text>
        
        <Text style={styles.heading}>3. User Accounts</Text>
        <Text style={styles.body}>You must provide accurate and complete information when creating an account. You are responsible for maintaining the confidentiality of your account credentials. Users must be at least 18 years old.</Text>
        
        <Text style={styles.heading}>4. Driver Requirements</Text>
        <Text style={styles.body}>Drivers must submit valid identification, vehicle documentation, roadworthy certificates, police clearance, and a profile photo for verification. Mover reserves the right to approve or decline any driver application.</Text>
        
        <Text style={styles.heading}>5. Job Posting & Quotes</Text>
        <Text style={styles.body}>Users post jobs describing items to be moved. Verified drivers submit quotes. Users select a quote and pay through the platform. Once payment is made, both parties can communicate via the in-app chat.</Text>
        
        <Text style={styles.heading}>6. Payments & Commission</Text>
        <Text style={styles.body}>All payments are processed through Paystack. An 8% platform commission is deducted from each transaction. Drivers receive earnings minus the commission. Withdrawal requests are processed on Monday, Tuesday, and Thursday between 8:00 AM and 5:00 PM.</Text>
        
        <Text style={styles.heading}>7. Cancellations & Refunds</Text>
        <Text style={styles.body}>Users may edit or delete jobs in "pending" status. Once a quote is accepted and payment is made, cancellation is subject to our refund policy. Refund requests are reviewed by our team and credits are issued to the user's wallet.</Text>
        
        <Text style={styles.heading}>8. User Conduct</Text>
        <Text style={styles.body}>Users and drivers must treat each other with respect. Any abusive, fraudulent, or harmful behavior may result in account suspension or termination. Drivers found repeatedly late may be subject to disciplinary action.</Text>
        
        <Text style={styles.heading}>9. Limitation of Liability</Text>
        <Text style={styles.body}>Mover is not liable for any damages, losses, or injuries that occur during the moving process. Users and drivers engage at their own risk. We recommend appropriate insurance for valuable items.</Text>
        
        <Text style={styles.heading}>10. Modifications</Text>
        <Text style={styles.body}>Mover reserves the right to modify these terms at any time. Continued use of the app after changes constitutes acceptance of the updated terms.</Text>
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
