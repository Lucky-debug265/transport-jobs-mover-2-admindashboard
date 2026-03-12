import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { userAPI, driverAPI } from '../../src/services/api';

export default function AnalyticsScreen() {
  const insets = useSafeAreaInsets();
  const [wallet, setWallet] = useState<any>(null);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = async () => {
    try {
      const [walletRes, transRes, historyRes] = await Promise.all([
        userAPI.getWallet(),
        driverAPI.getTransactions(),
        driverAPI.getHistory(),
      ]);
      setWallet(walletRes.data);
      setTransactions(transRes.data);
      setHistory(historyRes.data);
    } catch (error) {
      console.error('Error loading analytics:', error);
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

  const totalEarnings = transactions
    .filter((t) => t.type === 'earning')
    .reduce((sum, t) => sum + t.amount, 0);

  return (
    <View style={styles.container}>
      <Header title="Analytics" showBack />
      
      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
      >
        {/* Stats Cards */}
        <View style={styles.statsGrid}>
          <View style={[styles.statCard, { backgroundColor: COLORS.primary }]}>
            <Feather name="briefcase" size={24} color={COLORS.white} />
            <Text style={styles.statValue}>{history.length}</Text>
            <Text style={styles.statLabel}>Completed Jobs</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: COLORS.info }]}>
            <Feather name="dollar-sign" size={24} color={COLORS.white} />
            <Text style={styles.statValue}>
              {wallet?.currency_symbol}{totalEarnings.toFixed(0)}
            </Text>
            <Text style={styles.statLabel}>Total Earned</Text>
          </View>
        </View>

        <View style={styles.statsGrid}>
          <View style={[styles.statCard, { backgroundColor: COLORS.warning }]}>
            <Feather name="clock" size={24} color={COLORS.white} />
            <Text style={styles.statValue}>
              {wallet?.currency_symbol}{wallet?.pending_balance?.toFixed(0) || 0}
            </Text>
            <Text style={styles.statLabel}>Pending</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: COLORS.success }]}>
            <Feather name="trending-up" size={24} color={COLORS.white} />
            <Text style={styles.statValue}>
              {wallet?.currency_symbol}{wallet?.available_balance?.toFixed(0) || 0}
            </Text>
            <Text style={styles.statLabel}>Available</Text>
          </View>
        </View>

        {/* Commission Info */}
        <View style={styles.infoCard}>
          <Feather name="percent" size={20} color={COLORS.info} />
          <View style={styles.infoContent}>
            <Text style={styles.infoTitle}>Platform Commission</Text>
            <Text style={styles.infoText}>
              8% commission is deducted from each job earning
            </Text>
          </View>
        </View>

        {/* Recent Earnings */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Recent Earnings</Text>
          {transactions.length === 0 ? (
            <View style={styles.emptyState}>
              <Feather name="activity" size={40} color={COLORS.lightGray} />
              <Text style={styles.emptyText}>No earnings yet</Text>
            </View>
          ) : (
            transactions.slice(0, 5).map((trans, index) => (
              <View key={index} style={styles.earningItem}>
                <View style={styles.earningIcon}>
                  <Feather name="check-circle" size={20} color={COLORS.primary} />
                </View>
                <View style={styles.earningInfo}>
                  <Text style={styles.earningDesc}>{trans.description}</Text>
                  <Text style={styles.earningDate}>
                    {new Date(trans.created_at).toLocaleDateString()}
                  </Text>
                </View>
                <Text style={styles.earningAmount}>
                  +{wallet?.currency_symbol}{trans.amount?.toFixed(2)}
                </Text>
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
  statsGrid: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
  },
  statCard: {
    flex: 1,
    borderRadius: SIZES.radiusLg,
    padding: 20,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 28,
    fontWeight: 'bold',
    color: COLORS.white,
    marginTop: 8,
  },
  statLabel: {
    fontSize: 12,
    color: COLORS.white,
    opacity: 0.9,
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
  infoContent: {
    flex: 1,
  },
  infoTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.info,
  },
  infoText: {
    fontSize: 13,
    color: COLORS.info,
    marginTop: 2,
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
  earningItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    padding: 16,
    borderRadius: SIZES.radius,
    marginBottom: 8,
  },
  earningIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.primaryLight + '30',
    alignItems: 'center',
    justifyContent: 'center',
  },
  earningInfo: {
    flex: 1,
    marginLeft: 12,
  },
  earningDesc: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.black,
  },
  earningDate: {
    fontSize: 12,
    color: COLORS.gray,
    marginTop: 2,
  },
  earningAmount: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.primary,
  },
});
