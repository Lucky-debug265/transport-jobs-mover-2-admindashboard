import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
  ScrollView,
  Alert,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { SkeletonList } from '../../src/components/Skeleton';
import { adminAPI, invalidateApi } from '../../src/services/api';

type AccountType = 'user' | 'driver';
type Direction = 'credit' | 'debit';
type ReasonId = 'refund' | 'bonus' | 'correction' | 'other';

interface Account {
  id: string;
  account_type: AccountType;
  full_name: string;
  email: string;
  phone: string;
  country: string;
  currency: string;
  currency_symbol: string;
  balance: number;
}

interface Adjustment {
  id?: string;
  direction: Direction;
  amount: number;
  reason: ReasonId;
  note?: string;
  balance_before: number;
  balance_after: number;
  currency_symbol: string;
  admin_email?: string;
  account_name?: string;
  account_type: AccountType;
  created_at: string;
}

const REASONS: { id: ReasonId; label: string }[] = [
  { id: 'refund', label: 'Refund' },
  { id: 'bonus', label: 'Bonus' },
  { id: 'correction', label: 'Correction' },
  { id: 'other', label: 'Other' },
];

const fmtDate = (iso: string) => {
  try {
    return new Date(iso).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return iso;
  }
};

const initials = (name: string) =>
  name.trim().split(' ').filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase();

export default function WalletManagementScreen() {
  const insets = useSafeAreaInsets();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [tab, setTab] = useState<'search' | 'recent'>('search');

  // ── Search tab ────────────────────────────────────────────────────────
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<Account[]>([]);

  // ── Recent tab ────────────────────────────────────────────────────────
  const [recentAdj, setRecentAdj] = useState<Adjustment[]>([]);
  const [recentLoading, setRecentLoading] = useState(false);
  const [recentRefreshing, setRecentRefreshing] = useState(false);

  // ── Account detail modal ──────────────────────────────────────────────
  const [selectedAccount, setSelectedAccount] = useState<Account | null>(null);
  const [accountDetail, setAccountDetail] = useState<{ account: Account; adjustments: Adjustment[] } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // ── Adjust balance modal ──────────────────────────────────────────────
  const [showAdjust, setShowAdjust] = useState(false);
  const [adjDir, setAdjDir] = useState<Direction>('credit');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState<ReasonId>('correction');
  const [adjNote, setAdjNote] = useState('');
  const [adjLoading, setAdjLoading] = useState(false);

  // ── Handlers ──────────────────────────────────────────────────────────
  const doSearch = useCallback(async (q: string) => {
    if (q.trim().length < 2) { setResults([]); setSearching(false); return; }
    setSearching(true);
    try {
      const res = await adminAPI.searchWallets(q.trim());
      setResults(res.data ?? []);
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  }, []);

  const onQueryChange = (text: string) => {
    setQuery(text);
    if (timerRef.current) clearTimeout(timerRef.current);
    if (text.trim().length < 2) { setResults([]); setSearching(false); return; }
    setSearching(true);
    timerRef.current = setTimeout(() => doSearch(text), 350);
  };

  const loadRecent = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRecentRefreshing(true); else setRecentLoading(true);
    try {
      const res = await adminAPI.getWalletAdjustments();
      setRecentAdj(res.data ?? []);
    } catch { /* silent */ }
    finally { setRecentLoading(false); setRecentRefreshing(false); }
  }, []);

  useEffect(() => {
    if (tab === 'recent') loadRecent();
  }, [tab, loadRecent]);

  const openAccount = async (account: Account) => {
    setSelectedAccount(account);
    setDetailLoading(true);
    try {
      const res = await adminAPI.getWallet(account.account_type, account.id);
      setAccountDetail(res.data);
    } catch {
      setAccountDetail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const closeAccount = () => {
    setSelectedAccount(null);
    setAccountDetail(null);
    setShowAdjust(false);
    resetAdjForm();
  };

  const resetAdjForm = () => {
    setAdjDir('credit');
    setAdjAmount('');
    setAdjReason('correction');
    setAdjNote('');
  };

  const submitAdjustment = async () => {
    const amount = parseFloat(adjAmount);
    if (!amount || amount <= 0 || isNaN(amount)) {
      Alert.alert('Validation', 'Please enter a valid amount greater than zero.');
      return;
    }
    if (!selectedAccount) return;
    const sym = accountDetail?.account.currency_symbol ?? selectedAccount.currency_symbol;
    const reasonLabel = REASONS.find(r => r.id === adjReason)?.label ?? adjReason;
    const dirVerb = adjDir === 'credit' ? 'add' : 'deduct';
    const dirPrep = adjDir === 'credit' ? 'to' : 'from';

    Alert.alert(
      'Confirm Adjustment',
      `${dirVerb.charAt(0).toUpperCase() + dirVerb.slice(1)} ${sym}${amount.toFixed(2)} (${reasonLabel}) ${dirPrep} ${selectedAccount.full_name}'s wallet?${adjNote ? `\n\nNote: "${adjNote}"` : ''}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm',
          style: adjDir === 'debit' ? 'destructive' : 'default',
          onPress: async () => {
            setAdjLoading(true);
            try {
              await adminAPI.adjustWallet(
                selectedAccount.account_type,
                selectedAccount.id,
                { direction: adjDir, amount, reason: adjReason, note: adjNote.trim() || undefined },
              );
              const fresh = await adminAPI.getWallet(selectedAccount.account_type, selectedAccount.id);
              setAccountDetail(fresh.data);
              setShowAdjust(false);
              resetAdjForm();
              invalidateApi('/admin/wallets');
              Alert.alert('Success', `Wallet adjusted. New balance: ${sym}${fresh.data.account.balance.toFixed(2)}`);
            } catch (err: any) {
              Alert.alert('Error', err?.response?.data?.detail ?? 'Failed to adjust wallet. Please try again.');
            } finally {
              setAdjLoading(false);
            }
          },
        },
      ]
    );
  };

  // ── Render helpers ────────────────────────────────────────────────────
  const renderAccountCard = ({ item }: { item: Account }) => (
    <TouchableOpacity style={styles.accountCard} onPress={() => openAccount(item)} activeOpacity={0.7}>
      <View style={[styles.acAvatar, { backgroundColor: item.account_type === 'driver' ? COLORS.primary : COLORS.info }]}>
        <Text style={styles.acAvatarText}>{initials(item.full_name)}</Text>
      </View>
      <View style={styles.acMeta}>
        <View style={styles.acNameRow}>
          <Text style={styles.acName} numberOfLines={1}>{item.full_name}</Text>
          <View style={[styles.typeBadge, item.account_type === 'driver' ? styles.driverBadge : styles.userBadge]}>
            <Text style={styles.typeBadgeText}>{item.account_type === 'driver' ? 'Driver' : 'User'}</Text>
          </View>
        </View>
        <Text style={styles.acEmail} numberOfLines={1}>{item.email}</Text>
        {!!item.country && <Text style={styles.acCountry} numberOfLines={1}>{item.country}</Text>}
      </View>
      <View style={styles.acBalCol}>
        <Text style={styles.acBal}>{item.currency_symbol}{item.balance.toFixed(2)}</Text>
        <Text style={styles.acCur}>{item.currency}</Text>
      </View>
    </TouchableOpacity>
  );

  const renderAdjRow = (adj: Adjustment, idx: number) => (
    <View key={adj.id ?? String(idx)} style={styles.adjRow}>
      <View style={[styles.adjDot, { backgroundColor: adj.direction === 'credit' ? COLORS.success : COLORS.danger }]} />
      <View style={styles.adjMeta}>
        {!!adj.account_name && <Text style={styles.adjName} numberOfLines={1}>{adj.account_name}</Text>}
        <Text style={styles.adjSub}>
          {adj.account_type === 'driver' ? 'Driver' : 'User'} · {REASONS.find(r => r.id === adj.reason)?.label ?? adj.reason}
        </Text>
        {!!adj.note && <Text style={styles.adjNote} numberOfLines={1}>{'"'}{adj.note}{'"'}</Text>}
        {!!adj.admin_email && <Text style={styles.adjAdmin}>By: {adj.admin_email}</Text>}
        <Text style={styles.adjDate}>{fmtDate(adj.created_at)}</Text>
      </View>
      <View style={styles.adjAmtCol}>
        <Text style={[styles.adjAmt, { color: adj.direction === 'credit' ? COLORS.success : COLORS.danger }]}>
          {adj.direction === 'credit' ? '+' : '−'}{adj.currency_symbol}{adj.amount.toFixed(2)}
        </Text>
        <Text style={styles.adjBalAfter}>Bal: {adj.currency_symbol}{adj.balance_after.toFixed(2)}</Text>
      </View>
    </View>
  );

  // ── Render ────────────────────────────────────────────────────────────
  return (
    <View style={styles.container}>
      <Header title="Wallet Management" showBack />

      {/* Tabs */}
      <View style={styles.tabsRow}>
        {(['search', 'recent'] as const).map(t => (
          <TouchableOpacity key={t} style={[styles.tabBtn, tab === t && styles.tabBtnActive]} onPress={() => setTab(t)}>
            <Feather name={t === 'search' ? 'search' : 'clock'} size={14} color={tab === t ? COLORS.primary : COLORS.gray} />
            <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>
              {t === 'search' ? 'Search Accounts' : 'Recent Adjustments'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* ── Search Tab ────────────────────────────────────────────── */}
      {tab === 'search' && (
        <>
          <View style={styles.searchSection}>
            <View style={styles.searchBar}>
              <Feather name="search" size={18} color={COLORS.gray} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search by name or email..."
                placeholderTextColor={COLORS.gray}
                value={query}
                onChangeText={onQueryChange}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
              />
              {query.length > 0 && (
                <TouchableOpacity onPress={() => { setQuery(''); setResults([]); setSearching(false); }}>
                  <Feather name="x" size={18} color={COLORS.gray} />
                </TouchableOpacity>
              )}
            </View>
            <Text style={styles.searchHint}>
              {query.length === 0
                ? 'Type at least 2 characters to search users & drivers'
                : query.length < 2 ? 'Keep typing…'
                : searching ? 'Searching…'
                : `${results.length} account${results.length !== 1 ? 's' : ''} found`}
            </Text>
          </View>

          {searching
            ? <SkeletonList count={4} />
            : results.length > 0
            ? (
              <FlatList
                data={results}
                renderItem={renderAccountCard}
                keyExtractor={item => `${item.account_type}-${item.id}`}
                contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 20 }}
                ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
              />
            )
            : query.length >= 2
            ? (
              <View style={styles.emptyState}>
                <Feather name="inbox" size={48} color={COLORS.lightGray} />
                <Text style={styles.emptyText}>No accounts found for {'"'}{query}{'"'}</Text>
              </View>
            )
            : (
              <View style={styles.promptState}>
                <Feather name="credit-card" size={56} color={COLORS.lightGray} />
                <Text style={styles.promptTitle}>Wallet Management</Text>
                <Text style={styles.promptSub}>
                  Search for a user or driver to view their wallet balance, adjustment history, and make manual changes.
                </Text>
              </View>
            )
          }
        </>
      )}

      {/* ── Recent Adjustments Tab ────────────────────────────────── */}
      {tab === 'recent' && (
        recentLoading
          ? <SkeletonList count={5} />
          : (
            <ScrollView
              contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 20 }}
              refreshControl={
                <RefreshControl
                  refreshing={recentRefreshing}
                  onRefresh={() => loadRecent(true)}
                  colors={[COLORS.primary]}
                  tintColor={COLORS.primary}
                />
              }
            >
              {recentAdj.length === 0
                ? (
                  <View style={styles.emptyState}>
                    <Feather name="clock" size={48} color={COLORS.lightGray} />
                    <Text style={styles.emptyText}>No adjustments yet</Text>
                  </View>
                )
                : (
                  <View style={styles.adjList}>
                    <Text style={styles.adjListTitle}>Last {recentAdj.length} adjustment{recentAdj.length !== 1 ? 's' : ''}</Text>
                    {recentAdj.map((adj, i) => renderAdjRow(adj, i))}
                  </View>
                )
              }
            </ScrollView>
          )
      )}

      {/* ── Account Detail Modal ───────────────────────────────────── */}
      <Modal
        visible={!!selectedAccount}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={closeAccount}
      >
        <View style={[styles.detailModal, { paddingTop: insets.top }]}>
          <View style={styles.detailHeader}>
            <TouchableOpacity onPress={closeAccount} style={styles.iconBtn}>
              <Feather name="x" size={24} color={COLORS.black} />
            </TouchableOpacity>
            <Text style={styles.detailTitle}>Account Details</Text>
            <View style={{ width: 44 }} />
          </View>

          {detailLoading
            ? <SkeletonList count={4} header />
            : accountDetail
            ? (
              <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}>
                {/* Summary */}
                <View style={styles.summaryCard}>
                  <View style={[styles.summaryAvatar, { backgroundColor: accountDetail.account.account_type === 'driver' ? COLORS.primary : COLORS.info }]}>
                    <Text style={styles.summaryAvatarText}>{initials(accountDetail.account.full_name)}</Text>
                  </View>
                  <Text style={styles.summaryName}>{accountDetail.account.full_name}</Text>
                  <Text style={styles.summaryEmail}>{accountDetail.account.email}</Text>
                  {!!accountDetail.account.phone && <Text style={styles.summaryPhone}>{accountDetail.account.phone}</Text>}
                  <View style={[styles.typeBadge, accountDetail.account.account_type === 'driver' ? styles.driverBadge : styles.userBadge, { marginTop: 8 }]}>
                    <Text style={styles.typeBadgeText}>{accountDetail.account.account_type === 'driver' ? 'Driver' : 'User'}</Text>
                  </View>
                  <View style={styles.balanceBigCard}>
                    <Text style={styles.balanceBigLabel}>Current Balance</Text>
                    <Text style={styles.balanceBigAmt}>
                      {accountDetail.account.currency_symbol}{accountDetail.account.balance.toFixed(2)}
                    </Text>
                    <Text style={styles.balanceBigCur}>{accountDetail.account.currency} · {accountDetail.account.country}</Text>
                  </View>
                </View>

                {/* Adjust Button */}
                <View style={styles.adjustRow}>
                  <TouchableOpacity style={styles.adjustBtn} onPress={() => setShowAdjust(true)}>
                    <Feather name="edit-2" size={16} color={COLORS.white} />
                    <Text style={styles.adjustBtnText}>Adjust Balance</Text>
                  </TouchableOpacity>
                </View>

                {/* Adjustment History */}
                <View style={styles.historySection}>
                  <Text style={styles.historyTitle}>
                    Adjustment History ({accountDetail.adjustments.length})
                  </Text>
                  {accountDetail.adjustments.length === 0
                    ? (
                      <View style={styles.historyEmpty}>
                        <Feather name="inbox" size={32} color={COLORS.lightGray} />
                        <Text style={styles.historyEmptyText}>No manual adjustments made yet</Text>
                      </View>
                    )
                    : (
                      <View style={styles.adjList}>
                        {accountDetail.adjustments.map((adj, i) => renderAdjRow(adj, i))}
                      </View>
                    )
                  }
                </View>
              </ScrollView>
            )
            : (
              <View style={styles.emptyState}>
                <Feather name="alert-circle" size={40} color={COLORS.danger} />
                <Text style={styles.emptyText}>Failed to load account details</Text>
                <TouchableOpacity style={styles.retryBtn} onPress={() => selectedAccount && openAccount(selectedAccount)}>
                  <Text style={styles.retryBtnText}>Retry</Text>
                </TouchableOpacity>
              </View>
            )
          }
        </View>
      </Modal>

      {/* ── Adjust Balance Bottom Sheet ───────────────────────────── */}
      <Modal
        visible={showAdjust}
        animationType="slide"
        transparent
        onRequestClose={() => { setShowAdjust(false); resetAdjForm(); }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.adjOverlay}
        >
          <View style={[styles.adjSheet, { paddingBottom: Math.max(insets.bottom, 20) }]}>
            <View style={styles.adjSheetHandle} />
            <View style={styles.adjSheetHeader}>
              <Text style={styles.adjSheetTitle}>Adjust Balance</Text>
              <TouchableOpacity onPress={() => { setShowAdjust(false); resetAdjForm(); }}>
                <Feather name="x" size={22} color={COLORS.black} />
              </TouchableOpacity>
            </View>

            {accountDetail && (
              <View style={styles.adjAccInfo}>
                <Text style={styles.adjAccName}>{accountDetail.account.full_name}</Text>
                <Text style={styles.adjCurBal}>
                  Current balance: {accountDetail.account.currency_symbol}{accountDetail.account.balance.toFixed(2)}
                </Text>
              </View>
            )}

            <Text style={styles.fieldLabel}>Direction *</Text>
            <View style={styles.dirRow}>
              <TouchableOpacity
                style={[styles.dirBtn, adjDir === 'credit' && { backgroundColor: COLORS.success, borderColor: COLORS.success }]}
                onPress={() => setAdjDir('credit')}
              >
                <Feather name="plus-circle" size={15} color={adjDir === 'credit' ? COLORS.white : COLORS.gray} />
                <Text style={[styles.dirBtnText, adjDir === 'credit' && { color: COLORS.white }]}>Credit (Add)</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.dirBtn, adjDir === 'debit' && { backgroundColor: COLORS.danger, borderColor: COLORS.danger }]}
                onPress={() => setAdjDir('debit')}
              >
                <Feather name="minus-circle" size={15} color={adjDir === 'debit' ? COLORS.white : COLORS.gray} />
                <Text style={[styles.dirBtnText, adjDir === 'debit' && { color: COLORS.white }]}>Debit (Deduct)</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.fieldLabel}>Amount *</Text>
            <View style={styles.amtRow}>
              <View style={styles.amtPrefixBox}>
                <Text style={styles.amtPrefix}>{accountDetail?.account.currency_symbol ?? 'R'}</Text>
              </View>
              <TextInput
                style={styles.amtInput}
                placeholder="0.00"
                placeholderTextColor={COLORS.gray}
                value={adjAmount}
                onChangeText={setAdjAmount}
                keyboardType="decimal-pad"
              />
            </View>

            <Text style={styles.fieldLabel}>Reason *</Text>
            <View style={styles.reasonRow}>
              {REASONS.map(r => (
                <TouchableOpacity
                  key={r.id}
                  style={[styles.reasonChip, adjReason === r.id && styles.reasonChipActive]}
                  onPress={() => setAdjReason(r.id)}
                >
                  <Text style={[styles.reasonChipText, adjReason === r.id && styles.reasonChipTextActive]}>
                    {r.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.fieldLabel}>Note (optional)</Text>
            <TextInput
              style={styles.noteInput}
              placeholder="Add a note for record keeping..."
              placeholderTextColor={COLORS.gray}
              value={adjNote}
              onChangeText={setAdjNote}
              multiline
              maxLength={300}
            />
            <Text style={styles.noteCount}>{adjNote.length}/300</Text>

            <TouchableOpacity
              style={[styles.submitBtn, adjLoading && styles.submitBtnDisabled]}
              onPress={submitAdjustment}
              disabled={adjLoading}
            >
              {adjLoading
                ? <ActivityIndicator size="small" color={COLORS.white} />
                : (
                  <>
                    <Feather name="check" size={16} color={COLORS.white} />
                    <Text style={styles.submitBtnText}>Apply Adjustment</Text>
                  </>
                )
              }
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },

  // Tabs
  tabsRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
    paddingHorizontal: 8,
    paddingVertical: 8,
    gap: 6,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: SIZES.radius,
    backgroundColor: COLORS.background,
  },
  tabBtnActive: { backgroundColor: COLORS.primary + '15' },
  tabText: { fontSize: 13, color: COLORS.gray, fontWeight: '600' },
  tabTextActive: { color: COLORS.primary },

  // Search section
  searchSection: {
    backgroundColor: COLORS.white,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.background,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 15, color: COLORS.black },
  searchHint: { fontSize: 12, color: COLORS.gray, marginTop: 7, marginLeft: 4 },

  // States
  emptyState: { alignItems: 'center', paddingTop: 60, paddingHorizontal: 24 },
  emptyText: { fontSize: 15, color: COLORS.gray, marginTop: 12, textAlign: 'center' },
  promptState: { alignItems: 'center', paddingTop: 80, paddingHorizontal: 32 },
  promptTitle: { fontSize: 18, fontWeight: '700', color: COLORS.black, marginTop: 16 },
  promptSub: { fontSize: 14, color: COLORS.gray, textAlign: 'center', marginTop: 8, lineHeight: 20 },

  // Account card (search results)
  accountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.lightGray,
    gap: 12,
  },
  acAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  acAvatarText: { color: COLORS.white, fontWeight: '700', fontSize: 16 },
  acMeta: { flex: 1 },
  acNameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 3 },
  acName: { fontSize: 15, fontWeight: '600', color: COLORS.black, flex: 1 },
  acEmail: { fontSize: 12, color: COLORS.gray },
  acCountry: { fontSize: 11, color: COLORS.gray, marginTop: 2 },
  acBalCol: { alignItems: 'flex-end' },
  acBal: { fontSize: 15, fontWeight: '700', color: COLORS.black },
  acCur: { fontSize: 11, color: COLORS.gray, marginTop: 2 },

  // Type badge
  typeBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  userBadge: { backgroundColor: COLORS.info + '25' },
  driverBadge: { backgroundColor: COLORS.primary + '20' },
  typeBadgeText: { fontSize: 10, fontWeight: '700', color: COLORS.black },

  // Adjustment rows
  adjList: { gap: 2 },
  adjListTitle: { fontSize: 13, color: COLORS.gray, fontWeight: '500', marginBottom: 12 },
  adjRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  adjDot: { width: 8, height: 8, borderRadius: 4, marginTop: 5 },
  adjMeta: { flex: 1 },
  adjName: { fontSize: 13, fontWeight: '600', color: COLORS.black, marginBottom: 2 },
  adjSub: { fontSize: 12, color: COLORS.gray },
  adjNote: { fontSize: 11, color: COLORS.darkGray, fontStyle: 'italic', marginTop: 2 },
  adjAdmin: { fontSize: 11, color: COLORS.gray, marginTop: 1 },
  adjDate: { fontSize: 11, color: COLORS.gray, marginTop: 2 },
  adjAmtCol: { alignItems: 'flex-end', minWidth: 80 },
  adjAmt: { fontSize: 14, fontWeight: '700' },
  adjBalAfter: { fontSize: 11, color: COLORS.gray, marginTop: 2 },

  // Account detail modal
  detailModal: { flex: 1, backgroundColor: COLORS.white },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  detailTitle: { fontSize: 18, fontWeight: '700', color: COLORS.black },
  iconBtn: { padding: 4 },

  // Summary card in detail
  summaryCard: {
    backgroundColor: COLORS.white,
    alignItems: 'center',
    padding: 24,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  summaryAvatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  summaryAvatarText: { color: COLORS.white, fontWeight: '800', fontSize: 24 },
  summaryName: { fontSize: 20, fontWeight: '700', color: COLORS.black, textAlign: 'center' },
  summaryEmail: { fontSize: 14, color: COLORS.gray, marginTop: 4, textAlign: 'center' },
  summaryPhone: { fontSize: 13, color: COLORS.darkGray, marginTop: 2, textAlign: 'center' },
  balanceBigCard: {
    marginTop: 16,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radiusLg,
    paddingHorizontal: 36,
    paddingVertical: 16,
    alignItems: 'center',
    minWidth: 220,
  },
  balanceBigLabel: { fontSize: 12, color: COLORS.white, opacity: 0.85 },
  balanceBigAmt: { fontSize: 34, fontWeight: '800', color: COLORS.white, marginTop: 4 },
  balanceBigCur: { fontSize: 12, color: COLORS.white, opacity: 0.75, marginTop: 4 },

  // Adjust button
  adjustRow: { padding: 16 },
  adjustBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.secondary,
    borderRadius: SIZES.radius,
    paddingVertical: 14,
  },
  adjustBtnText: { color: COLORS.white, fontWeight: '700', fontSize: 15 },

  // History section
  historySection: { paddingHorizontal: 16, paddingBottom: 16 },
  historyTitle: { fontSize: 16, fontWeight: '700', color: COLORS.black, marginBottom: 12 },
  historyEmpty: { alignItems: 'center', paddingVertical: 32 },
  historyEmptyText: { fontSize: 13, color: COLORS.gray, marginTop: 8 },

  // Retry
  retryBtn: {
    marginTop: 16,
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: SIZES.radius,
    backgroundColor: COLORS.primary,
  },
  retryBtnText: { color: COLORS.white, fontWeight: '600', fontSize: 14 },

  // Adjust bottom sheet
  adjOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  adjSheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
  },
  adjSheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.lightGray,
    alignSelf: 'center',
    marginBottom: 16,
  },
  adjSheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  adjSheetTitle: { fontSize: 18, fontWeight: '700', color: COLORS.black },
  adjAccInfo: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius,
    padding: 12,
    marginBottom: 16,
  },
  adjAccName: { fontSize: 14, fontWeight: '600', color: COLORS.black },
  adjCurBal: { fontSize: 13, color: COLORS.gray, marginTop: 2 },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.darkGray,
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  dirRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  dirBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: SIZES.radius,
    borderWidth: 1.5,
    borderColor: COLORS.lightGray,
    backgroundColor: COLORS.background,
  },
  dirBtnText: { fontSize: 13, fontWeight: '600', color: COLORS.gray },
  amtRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    borderRadius: SIZES.radius,
    borderWidth: 1.5,
    borderColor: COLORS.lightGray,
    overflow: 'hidden',
  },
  amtPrefixBox: {
    backgroundColor: COLORS.background,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRightWidth: 1,
    borderRightColor: COLORS.lightGray,
  },
  amtPrefix: { fontSize: 16, fontWeight: '700', color: COLORS.black },
  amtInput: { flex: 1, paddingHorizontal: 14, fontSize: 18, color: COLORS.black, fontWeight: '600' },
  reasonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  reasonChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: COLORS.background,
    borderWidth: 1.5,
    borderColor: COLORS.lightGray,
  },
  reasonChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  reasonChipText: { fontSize: 13, color: COLORS.gray, fontWeight: '600' },
  reasonChipTextActive: { color: COLORS.white },
  noteInput: {
    borderWidth: 1.5,
    borderColor: COLORS.lightGray,
    borderRadius: SIZES.radius,
    padding: 12,
    fontSize: 14,
    color: COLORS.black,
    minHeight: 70,
    marginBottom: 4,
    textAlignVertical: 'top',
  },
  noteCount: { fontSize: 11, color: COLORS.gray, textAlign: 'right', marginBottom: 16 },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius,
    paddingVertical: 14,
  },
  submitBtnDisabled: { opacity: 0.6 },
  submitBtnText: { color: COLORS.white, fontWeight: '700', fontSize: 15 },
});
