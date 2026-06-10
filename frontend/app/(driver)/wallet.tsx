import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, Alert } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { Button } from '../../src/components/Button';
import { Input } from '../../src/components/Input';
import { driverAPI, userAPI } from '../../src/services/api';
import { useAuthStore } from '../../src/store/authStore';

export default function DriverWalletScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuthStore();
  const [wallet, setWallet] = useState<any>(null);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);

  const loadData = async () => {
    try {
      const [walletRes, transRes] = await Promise.all([
        userAPI.getWallet(),
        driverAPI.getTransactions(),
      ]);
      setWallet(walletRes.data);
      setTransactions(transRes.data);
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

  // Refresh data every time the screen comes into focus
  useFocusEffect(
    useCallback(() => {
      loadData();
      // Auto-refresh every 15 seconds for dynamic updates
      const interval = setInterval(loadData, 15000);
      return () => clearInterval(interval);
    }, [])
  );

  const onRefresh = () => {
    setRefreshing(true);
    loadData();
  };

  const handleWithdraw = async () => {
    const amount = parseFloat(withdrawAmount);
    if (isNaN(amount) || amount <= 0) {
      Alert.alert('Error', 'Please enter a valid amount');
      return;
    }

    if (amount > wallet?.available_balance) {
      Alert.alert('Error', 'Insufficient balance');
      return;
    }

    setWithdrawing(true);
    try {
      await driverAPI.requestWithdrawal(amount);
      Alert.alert(
        'Withdrawal processed',
        'It may take 3 to 5 days depending on the bank you using.'
      );
      setWithdrawAmount('');
      loadData();
    } catch (error: any) {
      Alert.alert('Error', error.response?.data?.detail || 'Failed to request withdrawal');
    } finally {
      setWithdrawing(false);
    }
  };

  return (
    <View style={styles.container}>
      <Header title="My Wallet" showBack />
      
      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
      >
        {/* Balance Cards */}
        <View style={styles.balanceCards}>
          <View style={[styles.balanceCard, { backgroundColor: COLORS.primary }]}>
            <Text style={styles.balanceLabel}>Available Balance</Text>
            <Text style={styles.balanceAmount}>
              {wallet?.currency_symbol || '$'}{wallet?.available_balance?.toFixed(2) || '0.00'}
            </Text>
          </View>
          <View style={[styles.balanceCard, { backgroundColor: COLORS.warning }]}>
            <Text style={styles.balanceLabel}>Pending</Text>
            <Text style={styles.balanceAmount}>
              {wallet?.currency_symbol || '$'}{wallet?.pending_balance?.toFixed(2) || '0.00'}
            </Text>
          </View>
        </View>

        {/* Total Revenue */}
        <View style={styles.revenueCard}>
          <Feather name="trending-up" size={24} color={COLORS.primary} />
          <View style={styles.revenueInfo}>
            <Text style={styles.revenueLabel}>Total Revenue</Text>
            <Text style={styles.revenueAmount}>
              {wallet?.currency_symbol || '$'}{wallet?.total_revenue?.toFixed(2) || '0.00'}
            </Text>
          </View>
        </View>

        {/* Withdrawal Section */}
        <View style={styles.withdrawCard}>
          <Text style={styles.sectionTitle}>Request Withdrawal</Text>
          <View style={styles.withdrawInfo}>
            <Feather name="info" size={16} color={COLORS.info} />
            <Text style={styles.withdrawInfoText}>
              Withdrawals available on Mon, Tue, Thu (any time of day)
            </Text>
          </View>
          <Input
            label={`Amount (${wallet?.currency_symbol || '$'})`}
            placeholder="Enter withdrawal amount"
            value={withdrawAmount}
            onChangeText={setWithdrawAmount}
            keyboardType="numeric"
            leftIcon="dollar-sign"
          />
          <Button
            title="Request Withdrawal"
            onPress={handleWithdraw}
            loading={withdrawing}
            disabled={!wallet?.available_balance}
          />
        </View>

        {/* Transaction History */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Transaction History</Text>
          {transactions.length === 0 ? (
            <View style={styles.emptyState}>
              <Feather name="clock" size={40} color={COLORS.lightGray} />
              <Text style={styles.emptyText}>No transactions yet</Text>
            </View>
          ) : (
            transactions.map((trans, index) => {
              const isEarning = trans.type === 'earning';
              const isWithdrawal = trans.type === 'withdrawal';
              const iconName = isEarning ? 'arrow-down-left' : 'arrow-up-right';
              const iconColor = isEarning ? COLORS.primary : COLORS.danger;
              const iconBg = isEarning ? COLORS.primaryLight + '30' : COLORS.danger + '20';
              const amountColor = isEarning ? COLORS.primary : COLORS.danger;
              const amountPrefix = isEarning ? '+' : '-';

              return (
                <View key={index} style={styles.transactionItem}>
                  <View style={[styles.transactionIcon, { backgroundColor: iconBg }]}>
                    <Feather name={iconName} size={20} color={iconColor} />
                  </View>
                  <View style={styles.transactionInfo}>
                    <Text style={styles.transactionDesc}>{trans.description}</Text>
                    <View style={styles.transactionMeta}>
                      <Text style={styles.transactionDate}>
                        {new Date(trans.created_at).toLocaleDateString()}
                      </Text>
                      {isWithdrawal && trans.status && (
                        <View style={[
                          styles.transactionBadge,
                          { backgroundColor: trans.status === 'approved' ? COLORS.primary + '20' : COLORS.warning + '20' }
                        ]}>
                          <Text style={[
                            styles.transactionBadgeText,
                            { color: trans.status === 'approved' ? COLORS.primary : COLORS.warning }
                          ]}>
                            {trans.status === 'approved' ? 'Approved' : 'Pending'}
                          </Text>
                        </View>
                      )}
                      {isEarning && (
                        <View style={[styles.transactionBadge, { backgroundColor: COLORS.primary + '20' }]}>
                          <Text style={[styles.transactionBadgeText, { color: COLORS.primary }]}>
                            Earning
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                  <Text style={[styles.transactionAmount, { color: amountColor }]}>
                    {amountPrefix}{wallet?.currency_symbol}{trans.amount?.toFixed(2)}
                  </Text>
                </View>
              );
            })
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
  balanceCards: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  balanceCard: {
    flex: 1,
    borderRadius: SIZES.radiusLg,
    padding: 20,
  },
  balanceLabel: {
    fontSize: 13,
    color: COLORS.white,
    opacity: 0.9,
  },
  balanceAmount: {
    fontSize: 24,
    fontWeight: 'bold',
    color: COLORS.white,
    marginTop: 4,
  },
  revenueCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 20,
    marginBottom: 16,
    gap: 16,
  },
  revenueInfo: {
    flex: 1,
  },
  revenueLabel: {
    fontSize: 13,
    color: COLORS.gray,
  },
  revenueAmount: {
    fontSize: 22,
    fontWeight: 'bold',
    color: COLORS.black,
    marginTop: 2,
  },
  withdrawCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 12,
  },
  withdrawInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.info + '15',
    padding: 12,
    borderRadius: SIZES.radius,
    marginBottom: 16,
  },
  withdrawInfoText: {
    flex: 1,
    fontSize: 12,
    color: COLORS.info,
  },
  section: {
    marginBottom: 24,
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
  transactionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    padding: 16,
    borderRadius: SIZES.radius,
    marginBottom: 8,
  },
  transactionIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  transactionInfo: {
    flex: 1,
    marginLeft: 12,
  },
  transactionDesc: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.black,
  },
  transactionMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  transactionDate: {
    fontSize: 12,
    color: COLORS.gray,
  },
  transactionBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  transactionBadgeText: {
    fontSize: 10,
    fontWeight: '600',
  },
  transactionAmount: {
    fontSize: 16,
    fontWeight: '600',
  },
});
