import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS } from '../src/constants/theme';
import { Header } from '../src/components/Header';

export default function RefundPolicyScreen() {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.container}>
      <Header title="Refund Policy" showBack />
      <ScrollView style={styles.content} contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
        <Text style={styles.updated}>Last updated: January 2025</Text>
        
        <Text style={styles.heading}>1. Refund Eligibility</Text>
        <Text style={styles.body}>Refunds may be issued under the following circumstances:{"\n"}- Driver fails to show up for the scheduled job{"\n"}- Service was not performed as described{"\n"}- Driver cancelled after payment was made{"\n"}- Significant delay not communicated to the user</Text>
        
        <Text style={styles.heading}>2. How to Request a Refund</Text>
        <Text style={styles.body}>{'To request a refund, navigate to the job details page and tap "Request Refund." Provide a clear reason for the refund request. Our team will review it within 2-3 business days.'}</Text>
        
        <Text style={styles.heading}>3. Refund Process</Text>
        <Text style={styles.body}>Approved refunds are issued as credits to your Mover wallet. These credits can be used for future jobs on the platform. In exceptional circumstances, we may process a refund to your original payment method.</Text>
        
        <Text style={styles.heading}>4. Automatic Credits</Text>
        <Text style={styles.body}>If a job is reported as failed (driver no-show, cancellation by driver), credits may be automatically issued to your wallet.</Text>
        
        <Text style={styles.heading}>5. Non-Refundable Situations</Text>
        <Text style={styles.body}>Refunds will not be issued for:{"\n"}- Completed jobs where service was provided{"\n"}- User cancellations after driver has started the job{"\n"}- Disagreements about pricing after accepting a quote{"\n"}- Issues not reported within 48 hours of job completion</Text>
        
        <Text style={styles.heading}>6. Disputes</Text>
        <Text style={styles.body}>If you disagree with a refund decision, you may contact our support team at moverinfo1@gmail.com for further review. We aim to resolve all disputes fairly and promptly.</Text>
        
        <Text style={styles.heading}>7. Driver Earnings</Text>
        <Text style={styles.body}>{"When a refund is processed, the corresponding amount is deducted from the driver's pending balance. If the driver has already withdrawn funds, the amount will be deducted from future earnings."}</Text>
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
