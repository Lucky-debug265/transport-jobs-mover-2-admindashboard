import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  TextInput,
  Modal,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { userAPI, refundAPI } from '../../src/services/api';
import { useAuthStore } from '../../src/store/authStore';

export default function WalletScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuthStore();
  const [wallet, setWallet] = useState<any>(null);
  const [refunds, setRefunds] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Refund form states
  const [showRefundForm, setShowRefundForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [refundedAmount, setRefundedAmount] = useState(0);
  const [bankForm, setBankForm] = useState({
    bank_name: '',
    account_holder: '',
    account_number: '',
    branch_code: '',
  });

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

  const handleRequestRefund = () => {
    if (!wallet || wallet.credits <= 0) {
      Alert.alert('No Credits', 'You have no credits available for refund.');
      return;
    }
    setShowRefundForm(true);
  };

  const handleSubmitRefund = async () => {
    if (!bankForm.bank_name.trim()) {
      Alert.alert('Error', 'Please enter bank name');
      return;
    }
    if (!bankForm.account_holder.trim()) {
      Alert.alert('Error', 'Please enter account holder name');
      return;
    }
    if (!bankForm.account_number.trim()) {
      Alert.alert('Error', 'Please enter account number');
      return;
    }

    setSubmitting(true);
    try {
      const response = await refundAPI.walletRequest(bankForm);
      setRefundedAmount(response.data.amount);
      setShowRefundForm(false);
      setBankForm({ bank_name: '', account_holder: '', account_number: '', branch_code: '' });
      setShowSuccessModal(true);
      loadData();
    } catch (error: any) {
      Alert.alert('Error', error.response?.data?.detail || 'Failed to submit refund request');
    } finally {
      setSubmitting(false);
    }
  };

  const currencySymbol = wallet?.currency_symbol || '$';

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
            {currencySymbol}{wallet?.credits?.toFixed(2) || '0.00'}
          </Text>
          <Text style={styles.currencyText}>{wallet?.currency || 'USD'}</Text>

          {/* Request Refund Button */}
          <TouchableOpacity
            style={[styles.refundRequestBtn, (!wallet || wallet.credits <= 0) && styles.refundRequestBtnDisabled]}
            onPress={handleRequestRefund}
            disabled={!wallet || wallet.credits <= 0}
          >
            <Feather name="dollar-sign" size={18} color={!wallet || wallet.credits <= 0 ? COLORS.gray : COLORS.primary} />
            <Text style={[styles.refundRequestText, (!wallet || wallet.credits <= 0) && { color: COLORS.gray }]}>
              Request Refund
            </Text>
          </TouchableOpacity>
        </View>

        {/* Credits Info */}
        <View style={styles.infoCard}>
          <Feather name="info" size={20} color={COLORS.info} />
          <Text style={styles.infoText}>
            Credits are automatically issued when a driver doesn't show up or a job is not completed.
            You can use credits for future jobs or request a refund to your bank account.
          </Text>
        </View>

        {/* Refund Requests */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Refund History</Text>
          {refunds.length === 0 ? (
            <View style={styles.emptyState}>
              <Feather name="inbox" size={40} color={COLORS.lightGray} />
              <Text style={styles.emptyText}>No refund requests</Text>
            </View>
          ) : (
            refunds.map((refund, index) => (
              <View key={refund.id || index} style={styles.refundItem}>
                <View style={styles.refundInfo}>
                  <Text style={styles.refundReason}>{refund.type === 'wallet_refund' ? 'Wallet Refund' : `Job #${refund.job_id?.slice(0, 8)}`}</Text>
                  <Text style={styles.refundAmountText}>
                    {currencySymbol}{refund.amount?.toFixed(2)}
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

      {/* Banking Details Form Modal */}
      <Modal visible={showRefundForm} animationType="slide" transparent>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalOverlay}>
          <View style={styles.formModal}>
            <View style={styles.formHeader}>
              <Text style={styles.formTitle}>Banking Details</Text>
              <TouchableOpacity onPress={() => setShowRefundForm(false)} style={styles.formCloseBtn}>
                <Feather name="x" size={22} color={COLORS.darkGray} />
              </TouchableOpacity>
            </View>

            <View style={styles.formAmountRow}>
              <Text style={styles.formAmountLabel}>Refund Amount</Text>
              <Text style={styles.formAmount}>{currencySymbol}{wallet?.credits?.toFixed(2) || '0.00'}</Text>
            </View>

            <ScrollView style={styles.formScroll} showsVerticalScrollIndicator={false}>
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Bank Name *</Text>
                <TextInput
                  style={styles.input}
                  value={bankForm.bank_name}
                  onChangeText={(v) => setBankForm({ ...bankForm, bank_name: v })}
                  placeholder="e.g. FNB, Standard Bank, Capitec"
                  placeholderTextColor={COLORS.gray}
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Account Holder Name *</Text>
                <TextInput
                  style={styles.input}
                  value={bankForm.account_holder}
                  onChangeText={(v) => setBankForm({ ...bankForm, account_holder: v })}
                  placeholder="Full name on bank account"
                  placeholderTextColor={COLORS.gray}
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Account Number *</Text>
                <TextInput
                  style={styles.input}
                  value={bankForm.account_number}
                  onChangeText={(v) => setBankForm({ ...bankForm, account_number: v })}
                  placeholder="Your bank account number"
                  placeholderTextColor={COLORS.gray}
                  keyboardType="numeric"
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Branch Code (Optional)</Text>
                <TextInput
                  style={styles.input}
                  value={bankForm.branch_code}
                  onChangeText={(v) => setBankForm({ ...bankForm, branch_code: v })}
                  placeholder="Branch code"
                  placeholderTextColor={COLORS.gray}
                  keyboardType="numeric"
                />
              </View>
            </ScrollView>

            <TouchableOpacity
              style={[styles.submitBtn, submitting && { opacity: 0.7 }]}
              onPress={handleSubmitRefund}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <>
                  <Feather name="send" size={18} color={COLORS.white} />
                  <Text style={styles.submitText}>Submit Refund Request</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Success Modal */}
      <Modal visible={showSuccessModal} animationType="fade" transparent>
        <View style={styles.successOverlay}>
          <View style={styles.successModal}>
            <View style={styles.successIconWrap}>
              <Feather name="check-circle" size={56} color={COLORS.primary} />
            </View>
            <Text style={styles.successTitle}>Refund Request Successful</Text>
            <Text style={styles.successAmount}>{currencySymbol}{refundedAmount.toFixed(2)}</Text>
            <Text style={styles.successDesc}>
              You will receive your refund within 3 to 5 days.
            </Text>
            <TouchableOpacity
              style={styles.successBtn}
              onPress={() => setShowSuccessModal(false)}
            >
              <Text style={styles.successBtnText}>OK</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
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
  refundRequestBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.white,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 25,
    marginTop: 18,
  },
  refundRequestBtnDisabled: {
    backgroundColor: COLORS.lightGray,
  },
  refundRequestText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.primary,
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
  refundReason: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.black,
  },
  refundAmountText: {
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
  // Banking form modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  formModal: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 32,
    maxHeight: '85%',
  },
  formHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  formTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: COLORS.black,
  },
  formCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  formAmountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.primary + '10',
    padding: 16,
    borderRadius: 12,
    marginBottom: 20,
  },
  formAmountLabel: {
    fontSize: 14,
    color: COLORS.darkGray,
    fontWeight: '500',
  },
  formAmount: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.primary,
  },
  formScroll: {
    marginBottom: 16,
  },
  inputGroup: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.darkGray,
    marginBottom: 6,
  },
  input: {
    backgroundColor: COLORS.background,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    color: COLORS.black,
    borderWidth: 1,
    borderColor: COLORS.lightGray,
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingVertical: 16,
    borderRadius: 14,
  },
  submitText: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.white,
  },
  // Success modal
  successOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  successModal: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    padding: 32,
    marginHorizontal: 32,
    alignItems: 'center',
  },
  successIconWrap: {
    marginBottom: 16,
  },
  successTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: COLORS.black,
    textAlign: 'center',
  },
  successAmount: {
    fontSize: 32,
    fontWeight: '800',
    color: COLORS.primary,
    marginTop: 8,
  },
  successDesc: {
    fontSize: 15,
    color: COLORS.gray,
    textAlign: 'center',
    marginTop: 10,
    lineHeight: 22,
  },
  successBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    paddingHorizontal: 48,
    borderRadius: 14,
    marginTop: 24,
  },
  successBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.white,
  },
});
