import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, TouchableOpacity, Alert } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { adminAPI } from '../../src/services/api';

// ─── Refund source taxonomy ─────────────────────────────────────────────
// `source` lets the admin tell at a glance where each refund originated.
// Values come from the backend (see /api/admin/refunds).
type RefundSource =
  | 'job_refund'        // user-initiated refund request for a posted/cancelled job
  | 'wallet_cashout'    // user is cashing out wallet credits to bank
  | 'driver_cancelled'  // driver cancelled the job
  | 'driver_no_show';   // user reported late driver and chose refund

interface RefundDoc {
  id: string;
  user_name: string;
  user_email: string;
  user_phone?: string;
  amount: number;
  amount_zar?: number;
  currency?: string;
  currency_symbol?: string;
  type?: string;
  source?: RefundSource;
  job_id?: string;
  reason?: string;
  status: 'pending' | 'refunded' | 'credited';
  created_at?: string;
  processed_at?: string;
  mid_job?: boolean;
  bank_details?: {
    bank_name: string;
    account_holder: string;
    account_number: string;
    branch_code?: string;
  };
}

// Visual metadata per source category.
const SOURCE_META: Record<RefundSource, {
  label: string;
  icon: keyof typeof Feather.glyphMap;
  color: string;
  description: string;
}> = {
  job_refund: {
    label: 'Job Refund Request',
    icon: 'file-text',
    color: '#1E88E5', // blue
    description: 'User requested a refund for a posted/cancelled job',
  },
  wallet_cashout: {
    label: 'Wallet Cash-out',
    icon: 'credit-card',
    color: '#43A047', // green
    description: 'User is cashing out their wallet credits to bank',
  },
  driver_cancelled: {
    label: 'Driver Cancelled',
    icon: 'x-circle',
    color: '#E53935', // red
    description: 'Driver cancelled the job — credit issued automatically',
  },
  driver_no_show: {
    label: 'Driver No-Show',
    icon: 'clock',
    color: '#FB8C00', // orange
    description: 'User reported a late driver — credit issued automatically',
  },
};

const FILTERS: { key: 'all' | 'pending' | 'credited' | 'refunded'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'credited', label: 'Credited' },
  { key: 'refunded', label: 'Refunded' },
];

function formatDate(iso?: string): string {
  if (!iso) return '';
  // Backend emits naive UTC; ensure parser treats it as UTC.
  const hasZone = /Z$|[+-]\d{2}:?\d{2}$/.test(iso);
  const d = new Date(hasZone ? iso : `${iso}Z`);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString();
}

export default function RefundsScreen() {
  const insets = useSafeAreaInsets();
  const [refunds, setRefunds] = useState<RefundDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<typeof FILTERS[number]['key']>('all');

  const loadRefunds = async () => {
    try {
      const response = await adminAPI.getRefunds();
      setRefunds(response.data || []);
    } catch (error) {
      console.error('Error loading refunds:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { loadRefunds(); }, []);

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
          } catch {
            Alert.alert('Error', 'Failed to process refund');
          }
        },
      },
    ]);
  };

  // Counts per category for the summary strip.
  const counts = useMemo(() => {
    const c: Record<RefundSource, number> & { pending: number; credited: number; refunded: number } = {
      job_refund: 0,
      wallet_cashout: 0,
      driver_cancelled: 0,
      driver_no_show: 0,
      pending: 0,
      credited: 0,
      refunded: 0,
    };
    for (const r of refunds) {
      const src: RefundSource = (r.source as RefundSource) || (r.type === 'wallet_refund' ? 'wallet_cashout' : 'job_refund');
      c[src] = (c[src] || 0) + 1;
      if (r.status === 'pending') c.pending += 1;
      else if (r.status === 'credited') c.credited += 1;
      else if (r.status === 'refunded') c.refunded += 1;
    }
    return c;
  }, [refunds]);

  const visible = useMemo(() => {
    if (filter === 'all') return refunds;
    return refunds.filter((r) => r.status === filter);
  }, [refunds, filter]);

  const statusBadge = (status: RefundDoc['status']) => {
    const map: Record<RefundDoc['status'], { bg: string; label: string }> = {
      pending:  { bg: COLORS.warning, label: 'Pending' },
      credited: { bg: COLORS.info,    label: 'Credited to Wallet' },
      refunded: { bg: COLORS.primary, label: 'Refunded' },
    };
    const m = map[status] || map.pending;
    return (
      <View style={[styles.statusBadge, { backgroundColor: m.bg }]}>
        <Text style={styles.statusText}>{m.label}</Text>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <Header title="Refund Requests" showBack />

      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
      >
        {/* Summary strip — counts per source */}
        <View style={styles.summaryStrip}>
          {(Object.keys(SOURCE_META) as RefundSource[]).map((src) => {
            const meta = SOURCE_META[src];
            return (
              <View key={src} style={styles.summaryCard}>
                <View style={[styles.summaryIconWrap, { backgroundColor: meta.color + '1A' }]}>
                  <Feather name={meta.icon} size={16} color={meta.color} />
                </View>
                <Text style={styles.summaryCount}>{counts[src] || 0}</Text>
                <Text style={styles.summaryLabel} numberOfLines={2}>{meta.label}</Text>
              </View>
            );
          })}
        </View>

        {/* Filter tabs */}
        <View style={styles.filterRow}>
          {FILTERS.map((f) => {
            const active = filter === f.key;
            const badgeCount = f.key === 'all'
              ? refunds.length
              : f.key === 'pending' ? counts.pending
              : f.key === 'credited' ? counts.credited
              : counts.refunded;
            return (
              <TouchableOpacity
                key={f.key}
                style={[styles.filterTab, active && styles.filterTabActive]}
                onPress={() => setFilter(f.key)}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>
                  {f.label} ({badgeCount})
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.countText}>
          Showing {visible.length} of {refunds.length} refund request{refunds.length === 1 ? '' : 's'}
        </Text>

        {visible.map((refund, index) => {
          const source: RefundSource = (refund.source as RefundSource) ||
            (refund.type === 'wallet_refund' ? 'wallet_cashout' : 'job_refund');
          const meta = SOURCE_META[source];
          const isInformational = refund.status === 'credited';
          return (
            <View key={refund.id || index} style={[styles.refundCard, { borderLeftColor: meta.color }]}>
              {/* Source tag */}
              <View style={styles.sourceRow}>
                <View style={[styles.sourceChip, { backgroundColor: meta.color + '15' }]}>
                  <Feather name={meta.icon} size={14} color={meta.color} />
                  <Text style={[styles.sourceChipText, { color: meta.color }]}>{meta.label}</Text>
                  {refund.mid_job ? (
                    <View style={styles.midJobTag}>
                      <Text style={styles.midJobTagText}>MID-JOB</Text>
                    </View>
                  ) : null}
                </View>
                {statusBadge(refund.status)}
              </View>
              <Text style={styles.sourceDescription}>{meta.description}</Text>

              {/* User header */}
              <View style={styles.refundHeader}>
                <View style={styles.userInfo}>
                  <Text style={styles.userName}>{refund.user_name || 'Unknown user'}</Text>
                  <Text style={styles.userEmail}>{refund.user_email}</Text>
                  {refund.user_phone ? (
                    <Text style={styles.userPhone}>{refund.user_phone}</Text>
                  ) : null}
                </View>
                <View style={styles.amountWrap}>
                  <Text style={styles.amountValue}>
                    {refund.currency_symbol || refund.currency || '$'}{Number(refund.amount || 0).toFixed(2)}
                  </Text>
                  <Text style={styles.currencyLabel}>{refund.currency || ''}</Text>
                  {refund.currency && refund.currency.toUpperCase() !== 'ZAR' && typeof refund.amount_zar === 'number' && (
                    <Text style={styles.zarBracket}>
                      (ZAR {Number(refund.amount_zar).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                    </Text>
                  )}
                </View>
              </View>

              {/* Meta details */}
              <View style={styles.refundDetails}>
                {refund.job_id ? (
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Job ID:</Text>
                    <Text style={styles.detailValue}>#{refund.job_id.slice(0, 10)}…</Text>
                  </View>
                ) : null}
                {refund.created_at ? (
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Received:</Text>
                    <Text style={styles.detailValue}>{formatDate(refund.created_at)}</Text>
                  </View>
                ) : null}
                {refund.reason ? (
                  <View style={styles.reasonContainer}>
                    <Text style={styles.detailLabel}>Reason / details:</Text>
                    <Text style={styles.reasonText}>{refund.reason}</Text>
                  </View>
                ) : null}
              </View>

              {/* Banking details only relevant for wallet cash-outs */}
              {refund.bank_details && (
                <View style={styles.bankSection}>
                  <View style={styles.bankHeader}>
                    <Feather name="credit-card" size={16} color={COLORS.primary} />
                    <Text style={styles.bankTitle}>Banking Details</Text>
                  </View>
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
              )}

              {/* Action / status hint */}
              {refund.status === 'pending' ? (
                <TouchableOpacity style={styles.processButton} onPress={() => handleProcess(refund.id)}>
                  <Feather name="check" size={18} color={COLORS.white} />
                  <Text style={styles.processButtonText}>Mark as Processed</Text>
                </TouchableOpacity>
              ) : isInformational ? (
                <View style={styles.infoHint}>
                  <Feather name="info" size={14} color={COLORS.info} />
                  <Text style={styles.infoHintText}>
                    Already credited to user&apos;s wallet — no admin action required.
                  </Text>
                </View>
              ) : null}
            </View>
          );
        })}

        {visible.length === 0 && !loading && (
          <View style={styles.emptyState}>
            <Feather name="rotate-ccw" size={48} color={COLORS.lightGray} />
            <Text style={styles.emptyText}>
              {filter === 'all' ? 'No refund requests' : `No ${filter} refunds`}
            </Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { flex: 1 },
  scrollContent: { padding: 16 },

  // Summary strip
  summaryStrip: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  summaryCard: {
    flex: 1,
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radius,
    padding: 10,
    alignItems: 'center',
  },
  summaryIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  summaryCount: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.black,
  },
  summaryLabel: {
    fontSize: 10,
    color: COLORS.gray,
    textAlign: 'center',
    marginTop: 2,
  },

  // Filter row
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
    flexWrap: 'wrap',
  },
  filterTab: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.lightGray,
  },
  filterTabActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  filterText: { fontSize: 12, color: COLORS.darkGray, fontWeight: '500' },
  filterTextActive: { color: COLORS.white, fontWeight: '600' },

  countText: { fontSize: 13, color: COLORS.gray, marginBottom: 12 },

  refundCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 14,
    marginBottom: 12,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.lightGray,
  },

  // Source tag row
  sourceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  sourceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
  },
  sourceChipText: { fontSize: 12, fontWeight: '600' },
  midJobTag: {
    marginLeft: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: COLORS.danger,
  },
  midJobTagText: { color: COLORS.white, fontSize: 9, fontWeight: '700' },
  sourceDescription: {
    fontSize: 11,
    color: COLORS.gray,
    marginBottom: 10,
    fontStyle: 'italic',
  },

  refundHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  userInfo: { flex: 1, marginRight: 8 },
  userName: { fontSize: 15, fontWeight: '600', color: COLORS.black },
  userEmail: { fontSize: 12, color: COLORS.gray, marginTop: 2 },
  userPhone: { fontSize: 12, color: COLORS.info, marginTop: 1 },
  amountWrap: { alignItems: 'flex-end' },
  amountValue: { fontSize: 18, color: COLORS.primary, fontWeight: '700' },
  currencyLabel: { fontSize: 10, color: COLORS.gray, marginTop: 1 },
  zarBracket: {
    fontSize: 11,
    color: COLORS.gray,
    fontWeight: '500',
    marginTop: 3,
  },

  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  statusText: { fontSize: 10, color: COLORS.white, fontWeight: '700' },

  refundDetails: {
    backgroundColor: COLORS.background,
    padding: 10,
    borderRadius: SIZES.radius,
    marginBottom: 10,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  detailLabel: { fontSize: 12, color: COLORS.gray },
  detailValue: { fontSize: 12, color: COLORS.black, fontWeight: '500' },
  reasonContainer: {
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
  },
  reasonText: { fontSize: 12, color: COLORS.darkGray, marginTop: 4, lineHeight: 18 },

  bankSection: {
    backgroundColor: COLORS.primary + '08',
    borderRadius: SIZES.radius,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.primary + '20',
  },
  bankHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  bankTitle: { fontSize: 13, fontWeight: '600', color: COLORS.primary },
  bankRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 3,
  },
  bankLabel: { fontSize: 12, color: COLORS.gray },
  bankValue: { fontSize: 12, fontWeight: '600', color: COLORS.black },

  processButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingVertical: 11,
    borderRadius: SIZES.radius,
  },
  processButtonText: { color: COLORS.white, fontWeight: '600' },

  infoHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 8,
    backgroundColor: COLORS.info + '12',
    borderRadius: SIZES.radius,
  },
  infoHintText: { fontSize: 11, color: COLORS.info, flex: 1 },

  emptyState: { alignItems: 'center', padding: 48 },
  emptyText: { marginTop: 12, fontSize: 14, color: COLORS.gray },
});
