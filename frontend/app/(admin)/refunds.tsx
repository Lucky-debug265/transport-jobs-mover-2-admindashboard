import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, TouchableOpacity, Alert } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { adminAPI } from '../../src/services/api';

export default function RefundsScreen() {
  const insets = useSafeAreaInsets();
  const [refunds, setRefunds] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadRefunds = async () => {
    try {
      const response = await adminAPI.getRefunds();
      setRefunds(response.data);
    } catch (error) {
      console.error('Error loading refunds:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadRefunds();
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    loadRefunds();
  };

  const handleProcess = async (id: string) => {
    Alert.alert('Process Refund', 'Mark this refund as processed?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Confirm',
        onPress: async () => {
          try {
            await adminAPI.processRefund(id);
            Alert.alert('Success', 'Refund marked as processed');
            loadRefunds();
          } catch (error) {
            Alert.alert('Error', 'Failed to process refund');
          }
        },
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <Header title="Refund Requests" showBack />
      
      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
      >
        <Text style={styles.countText}>{refunds.length} refund requests</Text>
        
        {refunds.map((refund, index) => (
          <View key={refund.id || index} style={styles.refundCard}>
            {/* Header */}
            <View style={styles.refundHeader}>
              <View style={styles.userInfo}>
                <Text style={styles.userName}>{refund.user_name}</Text>
                <Text style={styles.userEmail}>{refund.user_email}</Text>
                {refund.user_phone ? (
                  <Text style={styles.userPhone}>{refund.user_phone}</Text>
                ) : null}
              </View>
              <View style={[
                styles.statusBadge,
                { backgroundColor: refund.status === 'refunded' ? COLORS.primary : COLORS.warning }
              ]}>
                <Text style={styles.statusText}>
                  {refund.status === 'refunded' ? 'Refunded' : 'Pending'}
                </Text>
              </View>
            </View>

            {/* Amount & Type */}
            <View style={styles.refundDetails}>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Type:</Text>
                <Text style={styles.detailValue}>
                  {refund.type === 'wallet_refund' ? 'Wallet Refund' : 'Job Refund'}
                </Text>
              </View>
              {refund.job_id && (
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Job ID:</Text>
                  <Text style={styles.detailValue}>#{refund.job_id?.slice(0, 8)}</Text>
                </View>
              )}
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Amount:</Text>
                <Text style={styles.amountValue}>
                  {refund.currency_symbol || refund.currency || '$'}{refund.amount?.toFixed(2)}
                </Text>
              </View>
              {refund.reason && (
                <View style={styles.reasonContainer}>
                  <Text style={styles.detailLabel}>Reason:</Text>
                  <Text style={styles.reasonText}>{refund.reason}</Text>
                </View>
              )}
            </View>

            {/* Banking Details */}
            {refund.bank_details && (
              <View style={styles.bankSection}>
                <View style={styles.bankHeader}>
                  <Feather name="credit-card" size={16} color={COLORS.primary} />
                  <Text style={styles.bankTitle}>Banking Details</Text>
                </View>
                <View style={styles.bankDetails}>
                  <View style={styles.bankRow}>
                    <Text style={styles.bankLabel}>Bank:</Text>
                    <Text style={styles.bankValue}>{refund.bank_details.bank_name}</Text>
                  </View>
                  <View style={styles.bankRow}>
                    <Text style={styles.bankLabel}>Account Holder:</Text>
                    <Text style={styles.bankValue}>{refund.bank_details.account_holder}</Text>
                  </View>
                  <View style={styles.bankRow}>
                    <Text style={styles.bankLabel}>Account No:</Text>
                    <Text style={styles.bankValue}>{refund.bank_details.account_number}</Text>
                  </View>
                  {refund.bank_details.branch_code ? (
                    <View style={styles.bankRow}>
                      <Text style={styles.bankLabel}>Branch:</Text>
                      <Text style={styles.bankValue}>{refund.bank_details.branch_code}</Text>
                    </View>
                  ) : null}
                </View>
              </View>
            )}

            {refund.status === 'pending' && (
              <TouchableOpacity
                style={styles.processButton}
                onPress={() => handleProcess(refund.id)}
              >
                <Feather name="check" size={18} color={COLORS.white} />
                <Text style={styles.processButtonText}>Mark as Processed</Text>
              </TouchableOpacity>
            )}
          </View>
        ))}

        {refunds.length === 0 && !loading && (
          <View style={styles.emptyState}>
            <Feather name="rotate-ccw" size={48} color={COLORS.lightGray} />
            <Text style={styles.emptyText}>No refund requests</Text>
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
  refundCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 12,
  },
  refundHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  userInfo: {
    flex: 1,
  },
  userName: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
  },
  userEmail: {
    fontSize: 13,
    color: COLORS.gray,
    marginTop: 2,
  },
  userPhone: {
    fontSize: 13,
    color: COLORS.info,
    marginTop: 2,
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
  refundDetails: {
    backgroundColor: COLORS.background,
    padding: 12,
    borderRadius: SIZES.radius,
    marginBottom: 12,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  detailLabel: {
    fontSize: 13,
    color: COLORS.gray,
  },
  detailValue: {
    fontSize: 13,
    color: COLORS.black,
    fontWeight: '500',
  },
  amountValue: {
    fontSize: 18,
    color: COLORS.primary,
    fontWeight: 'bold',
  },
  reasonContainer: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
  },
  reasonText: {
    fontSize: 13,
    color: COLORS.darkGray,
    marginTop: 4,
    lineHeight: 20,
  },
  bankSection: {
    backgroundColor: COLORS.primary + '08',
    borderRadius: SIZES.radius,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.primary + '20',
  },
  bankHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  bankTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.primary,
  },
  bankDetails: {},
  bankRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  bankLabel: {
    fontSize: 13,
    color: COLORS.gray,
  },
  bankValue: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.black,
  },
  processButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingVertical: 12,
    borderRadius: SIZES.radius,
  },
  processButtonText: {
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
