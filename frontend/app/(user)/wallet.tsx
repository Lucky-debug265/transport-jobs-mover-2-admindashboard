import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { Button } from '../../src/components/Button';
import { userAPI, refundAPI } from '../../src/services/api';
import { useAuthStore } from '../../src/store/authStore';

export default function WalletScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuthStore();
  const [wallet, setWallet] = useState<any>(null);
  const [refunds, setRefunds] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = async () => {
    try {
      const [walletRes, refundsRes] = await Promise.all([
        userAPI.getWallet(),
        refundAPI.getAll(),
      ]);
      setWallet(walletRes.data);
      setRefunds(refundsRes.data);
    } catch (error) {
      console.error('Error loading wallet:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    loadData();
  };

  return (
    <View style={styles.container}>
      <Header title="My Wallet" showBack />
      
      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
      >
        {/* Credits Card */}
        <View style={styles.balanceCard}>
          <View style={styles.balanceIcon}>
            <Feather name="credit-card" size={32} color={COLORS.white} />
          </View>
          <Text style={styles.balanceLabel}>Available Credits</Text>
          <Text style={styles.balanceAmount}>
            {wallet?.currency_symbol || '$'}{wallet?.credits?.toFixed(2) || '0.00'}
          </Text>
          <Text style={styles.currencyText}>{wallet?.currency || 'USD'}</Text>
        </View>

        {/* Credits Info */}
        <View style={styles.infoCard}>
          <Feather name="info" size={20} color={COLORS.info} />
          <Text style={styles.infoText}>
            Credits are automatically issued when a driver doesn't show up or a job is not completed.
            You can use credits for future jobs or request a refund.
          </Text>
        </View>

        {/* Refund Requests */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Refund Requests</Text>
          {refunds.length === 0 ? (
            <View style={styles.emptyState}>
              <Feather name="inbox" size={40} color={COLORS.lightGray} />
              <Text style={styles.emptyText}>No refund requests</Text>
            </View>
          ) : (
            refunds.map((refund, index) => (
              <View key={index} style={styles.refundItem}>
                <View style={styles.refundInfo}>
                  <Text style={styles.refundJob}>Job #{refund.job_id?.slice(0, 8)}</Text>
                  <Text style={styles.refundAmount}>
                    {wallet?.currency_symbol}{refund.amount?.toFixed(2)}
                  </Text>
                </View>
                <View style={[
                  styles.refundStatus,
                  { backgroundColor: refund.status === 'refunded' ? COLORS.primary : COLORS.warning }
                ]}>
                  <Text style={styles.refundStatusText}>
                    {refund.status === 'refunded' ? 'Refunded' : 'Pending'}
                  </Text>
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
  },
  balanceCard: {
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radiusLg,
    padding: 24,
    alignItems: 'center',
    marginBottom: 16,
  },
  balanceIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  balanceLabel: {
    fontSize: 14,
    color: COLORS.white,
    opacity: 0.8,
  },
  balanceAmount: {
    fontSize: 36,
    fontWeight: 'bold',
    color: COLORS.white,
    marginTop: 4,
  },
  currencyText: {
    fontSize: 14,
    color: COLORS.white,
    opacity: 0.8,
    marginTop: 4,
  },
  infoCard: {
    flexDirection: 'row',
    backgroundColor: COLORS.info + '15',
    borderRadius: SIZES.radius,
    padding: 16,
    marginBottom: 24,
    gap: 12,
  },
  infoText: {
    flex: 1,
    fontSize: 13,
    color: COLORS.info,
    lineHeight: 20,
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 12,
  },
  emptyState: {
    alignItems: 'center',
    padding: 32,
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radius,
  },
  emptyText: {
    marginTop: 12,
    fontSize: 14,
    color: COLORS.gray,
  },
  refundItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    padding: 16,
    borderRadius: SIZES.radius,
    marginBottom: 8,
  },
  refundInfo: {
    flex: 1,
  },
  refundJob: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.black,
  },
  refundAmount: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.primary,
    marginTop: 4,
  },
  refundStatus: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  refundStatusText: {
    fontSize: 12,
    color: COLORS.white,
    fontWeight: '600',
  },
});
