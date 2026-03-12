import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { COLORS } from '../../src/constants/theme';
import { paymentAPI } from '../../src/services/api';

export default function PaymentCallbackScreen() {
  const router = useRouter();
  const { reference } = useLocalSearchParams();
  const [status, setStatus] = useState<'verifying' | 'success' | 'failed'>('verifying');

  useEffect(() => {
    if (reference) {
      verifyPayment();
    }
  }, [reference]);

  const verifyPayment = async () => {
    try {
      const response = await paymentAPI.verify(reference as string);
      if (response.data.status === 'success') {
        setStatus('success');
        setTimeout(() => {
          router.replace('/(user)/dashboard');
        }, 2000);
      } else {
        setStatus('failed');
      }
    } catch (error) {
      setStatus('failed');
    }
  };

  return (
    <View style={styles.container}>
      {status === 'verifying' && (
        <>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.text}>Verifying payment...</Text>
        </>
      )}
      {status === 'success' && (
        <>
          <View style={styles.successIcon}>
            <Feather name="check" size={48} color={COLORS.white} />
          </View>
          <Text style={styles.successText}>Payment Successful!</Text>
          <Text style={styles.subText}>Redirecting to dashboard...</Text>
        </>
      )}
      {status === 'failed' && (
        <>
          <View style={styles.failedIcon}>
            <Feather name="x" size={48} color={COLORS.white} />
          </View>
          <Text style={styles.failedText}>Payment Failed</Text>
          <Text style={styles.subText}>Please try again</Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  text: {
    marginTop: 16,
    fontSize: 16,
    color: COLORS.gray,
  },
  successIcon: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  successText: {
    marginTop: 24,
    fontSize: 24,
    fontWeight: 'bold',
    color: COLORS.primary,
  },
  failedIcon: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  failedText: {
    marginTop: 24,
    fontSize: 24,
    fontWeight: 'bold',
    color: COLORS.danger,
  },
  subText: {
    marginTop: 8,
    fontSize: 14,
    color: COLORS.gray,
  },
});
