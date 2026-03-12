import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, TouchableOpacity, Alert } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { adminAPI } from '../../src/services/api';

export default function WithdrawalsScreen() {
  const insets = useSafeAreaInsets();
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadWithdrawals = async () => {
    try {
      const response = await adminAPI.getWithdrawals();
      setWithdrawals(response.data);
    } catch (error) {
      console.error('Error loading withdrawals:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadWithdrawals();
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    loadWithdrawals();
  };

  const handleApprove = async (id: string) => {
    try {
      await adminAPI.approveWithdrawal(id);
      Alert.alert('Success', 'Withdrawal approved');
      loadWithdrawals();
    } catch (error) {
      Alert.alert('Error', 'Failed to approve withdrawal');
    }
  };

  return (
    <View style={styles.container}>
      <Header title="Withdrawal Requests" showBack />
      
      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
      >
        <Text style={styles.countText}>{withdrawals.length} withdrawal requests</Text>
        
        {withdrawals.map((withdrawal, index) => (
          <View key={index} style={styles.withdrawalCard}>
            <View style={styles.withdrawalHeader}>
              <View style={styles.driverInfo}>
                <Text style={styles.driverName}>{withdrawal.driver_name}</Text>
                <Text style={styles.amount}>
                  {withdrawal.currency} {withdrawal.amount?.toFixed(2)}
                </Text>
              </View>
              <View style={[
                styles.statusBadge,
                { backgroundColor: withdrawal.status === 'approved' ? COLORS.primary : COLORS.warning }
              ]}>
                <Text style={styles.statusText}>
                  {withdrawal.status === 'approved' ? 'Approved' : 'Pending'}
                </Text>
              </View>
            </View>

            {withdrawal.bank_details && (
              <View style={styles.bankDetails}>
                <Text style={styles.bankTitle}>Banking Details</Text>
                <View style={styles.bankRow}>
                  <Text style={styles.bankLabel}>Bank:</Text>
                  <Text style={styles.bankValue}>{withdrawal.bank_details.bank_name}</Text>
                </View>
                <View style={styles.bankRow}>
                  <Text style={styles.bankLabel}>Account:</Text>
                  <Text style={styles.bankValue}>****{withdrawal.bank_details.account_number?.slice(-4)}</Text>
                </View>
                <View style={styles.bankRow}>
                  <Text style={styles.bankLabel}>Holder:</Text>
                  <Text style={styles.bankValue}>{withdrawal.bank_details.account_holder}</Text>
                </View>
              </View>
            )}

            {withdrawal.status === 'pending' && (
              <TouchableOpacity
                style={styles.approveButton}
                onPress={() => handleApprove(withdrawal.id)}
              >
                <Feather name="check" size={18} color={COLORS.white} />
                <Text style={styles.approveButtonText}>Approve Withdrawal</Text>
              </TouchableOpacity>
            )}
          </View>
        ))}

        {withdrawals.length === 0 && !loading && (
          <View style={styles.emptyState}>
            <Feather name="dollar-sign" size={48} color={COLORS.lightGray} />
            <Text style={styles.emptyText}>No withdrawal requests</Text>
          </View>
        )}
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
  countText: {
    fontSize: 14,
    color: COLORS.gray,
    marginBottom: 16,
  },
  withdrawalCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 12,
  },
  withdrawalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  driverInfo: {
    flex: 1,
  },
  driverName: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
  },
  amount: {
    fontSize: 20,
    fontWeight: 'bold',
    color: COLORS.primary,
    marginTop: 4,
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusText: {
    fontSize: 12,
    color: COLORS.white,
    fontWeight: '600',
  },
  bankDetails: {
    backgroundColor: COLORS.background,
    padding: 12,
    borderRadius: SIZES.radius,
    marginBottom: 12,
  },
  bankTitle: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.darkGray,
    marginBottom: 8,
  },
  bankRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  bankLabel: {
    fontSize: 13,
    color: COLORS.gray,
  },
  bankValue: {
    fontSize: 13,
    color: COLORS.black,
    fontWeight: '500',
  },
  approveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingVertical: 12,
    borderRadius: SIZES.radius,
  },
  approveButtonText: {
    color: COLORS.white,
    fontWeight: '600',
  },
  emptyState: {
    alignItems: 'center',
    padding: 48,
  },
  emptyText: {
    marginTop: 12,
    fontSize: 14,
    color: COLORS.gray,
  },
});
