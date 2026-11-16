import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, RefreshControl, TextInput, TouchableOpacity, Modal, ScrollView } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { adminAPI } from '../../src/services/api';
import { SkeletonList } from '../../src/components/Skeleton';

type PayFilter = 'all' | 'paid' | 'pending';
type SortKey = 'date' | 'amount_zar' | 'job_id';
type SortDir = 'asc' | 'desc';

export default function AcceptedQuotesScreen() {
  const insets = useSafeAreaInsets();
  const [quotes, setQuotes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // ─── Filters ────────────────────────────────────────────────────────
  const [search, setSearch] = useState('');               // job id / driver / user
  const [country, setCountry] = useState<string>('all');  // user_country
  const [payStatus, setPayStatus] = useState<PayFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const [showSortPicker, setShowSortPicker] = useState(false);

  const loadQuotes = async () => {
    try {
      const response = await adminAPI.getAcceptedQuotes();
      setQuotes(response.data);
    } catch (error) {
      console.error('Error loading quotes:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadQuotes();
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    loadQuotes();
  };

  // Pull the unique country list from the data so the dropdown always
  // matches what's currently in the dataset.
  const countries = useMemo(() => {
    const set = new Set<string>();
    quotes.forEach((q) => {
      if (q.user_country) set.add(q.user_country);
      else if (q.job?.country) set.add(q.job.country);
    });
    return ['all', ...Array.from(set).sort()];
  }, [quotes]);

  // Apply filters + sort. We normalise amounts to ZAR for the "amount" sort
  // so multi-currency datasets sort apples-to-apples.
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    let arr = quotes.filter((q) => {
      const jobIdShort = (q.job?.id || '').toLowerCase();
      const driver = (q.driver_name || '').toLowerCase();
      const user = (q.job?.user_name || q.user_name || '').toLowerCase();
      const matchesSearch = !term ||
        jobIdShort.includes(term) ||
        driver.includes(term) ||
        user.includes(term);

      const qCountry = q.user_country || q.job?.country || '';
      const matchesCountry = country === 'all' || qCountry === country;

      const matchesPay = payStatus === 'all' ||
        (payStatus === 'paid' && q.payment_status === 'paid') ||
        (payStatus === 'pending' && q.payment_status !== 'paid');

      return matchesSearch && matchesCountry && matchesPay;
    });

    const dir = sortDir === 'asc' ? 1 : -1;
    arr = [...arr].sort((a, b) => {
      if (sortKey === 'amount_zar') {
        const av = Number(a.amount_zar ?? a.amount ?? 0);
        const bv = Number(b.amount_zar ?? b.amount ?? 0);
        return (av - bv) * dir;
      }
      if (sortKey === 'job_id') {
        return (String(a.job?.id || '').localeCompare(String(b.job?.id || ''))) * dir;
      }
      // default: date
      const at = new Date(a.created_at || a.job?.created_at || 0).getTime();
      const bt = new Date(b.created_at || b.job?.created_at || 0).getTime();
      return (at - bt) * dir;
    });

    return arr;
  }, [quotes, search, country, payStatus, sortKey, sortDir]);

  const clearFilters = () => {
    setSearch('');
    setCountry('all');
    setPayStatus('all');
    setSortKey('date');
    setSortDir('desc');
  };

  const activeFilterCount =
    (search ? 1 : 0) +
    (country !== 'all' ? 1 : 0) +
    (payStatus !== 'all' ? 1 : 0) +
    (sortKey !== 'date' || sortDir !== 'desc' ? 1 : 0);

  const sortLabel = {
    date: 'Date',
    amount_zar: 'Amount (ZAR)',
    job_id: 'Job ID',
  }[sortKey];

  return (
    <View style={styles.container}>
      <Header title="Accepted Quotes" showBack />
      
      {/* ─── Filter bar ───────────────────────────────────────────── */}
      <View style={styles.filterBar}>
        {/* Search by Job ID / driver / customer */}
        <View style={styles.searchWrap}>
          <Feather name="search" size={16} color={COLORS.gray} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search Job ID, driver or customer…"
            placeholderTextColor={COLORS.gray}
            style={styles.searchInput}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {search ? (
            <TouchableOpacity onPress={() => setSearch('')} hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}>
              <Feather name="x-circle" size={16} color={COLORS.gray} />
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.filterRow}>
          {/* Country */}
          <TouchableOpacity style={styles.filterChip} onPress={() => setShowCountryPicker(true)}>
            <Feather name="globe" size={13} color={COLORS.primary} />
            <Text style={styles.filterChipText} numberOfLines={1}>
              {country === 'all' ? 'All Countries' : country}
            </Text>
            <Feather name="chevron-down" size={13} color={COLORS.gray} />
          </TouchableOpacity>

          {/* Sort key + direction toggle */}
          <TouchableOpacity style={styles.filterChip} onPress={() => setShowSortPicker(true)}>
            <Feather name="filter" size={13} color={COLORS.primary} />
            <Text style={styles.filterChipText} numberOfLines={1}>{sortLabel}</Text>
            <Feather name="chevron-down" size={13} color={COLORS.gray} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.dirChip}
            onPress={() => setSortDir(sortDir === 'asc' ? 'desc' : 'asc')}
          >
            <Feather
              name={sortDir === 'asc' ? 'arrow-up' : 'arrow-down'}
              size={14}
              color={COLORS.primary}
            />
            <Text style={styles.dirChipText}>{sortDir === 'asc' ? 'ASC' : 'DESC'}</Text>
          </TouchableOpacity>
        </View>

        {/* Payment status segmented control */}
        <View style={styles.segRow}>
          {(['all', 'paid', 'pending'] as PayFilter[]).map((p) => {
            const active = payStatus === p;
            return (
              <TouchableOpacity
                key={p}
                style={[styles.segBtn, active && styles.segBtnActive]}
                onPress={() => setPayStatus(p)}
              >
                <Text style={[styles.segBtnText, active && styles.segBtnTextActive]}>
                  {p === 'all' ? 'All' : p === 'paid' ? 'Paid' : 'Pending Payment'}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {activeFilterCount > 0 && (
          <TouchableOpacity style={styles.clearBtn} onPress={clearFilters}>
            <Feather name="x" size={13} color={COLORS.danger} />
            <Text style={styles.clearBtnText}>Clear filters ({activeFilterCount})</Text>
          </TouchableOpacity>
        )}
      </View>
      
      <KeyboardAwareScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
        keyboardShouldPersistTaps="handled"
        enableOnAndroid
        extraScrollHeight={20}
      >
        {loading ? (
          <SkeletonList count={4} />
        ) : (
          <>
        <Text style={styles.countText}>
          {visible.length} of {quotes.length} accepted quote{quotes.length === 1 ? '' : 's'}
        </Text>
        
        {visible.map((quote, index) => (
          <View key={index} style={styles.quoteCard}>
            <View style={styles.quoteHeader}>
              <View style={styles.jobInfo}>
                <Text style={styles.jobId}>Job #{quote.job?.id?.slice(0, 8)}</Text>
                <Text style={styles.driverName}>{quote.driver_name}</Text>
              </View>
              <View style={[
                styles.statusBadge,
                { backgroundColor: quote.payment_status === 'paid' ? COLORS.primary : COLORS.warning }
              ]}>
                <Text style={styles.statusText}>
                  {quote.payment_status === 'paid' ? 'Paid' : 'Pending Payment'}
                </Text>
              </View>
            </View>

            <View style={styles.quoteDetails}>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Quote Amount (driver):</Text>
                <View style={styles.detailValueWrap}>
                  <Text style={styles.detailValue}>
                    {quote.driver_currency_symbol || '$'}{quote.amount?.toFixed(2)}
                    {quote.driver_currency && quote.driver_currency !== 'ZAR' ? ` ${quote.driver_currency}` : ''}
                  </Text>
                  {quote.driver_currency && quote.driver_currency !== 'ZAR' && typeof quote.amount_zar === 'number' && (
                    <Text style={styles.zarBracket}>
                      (ZAR {Number(quote.amount_zar).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                    </Text>
                  )}
                </View>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>
                  {quote.job?.item_type === 'staff_transport' ? '20% Commission:' : '8% Commission:'}
                </Text>
                <View style={styles.detailValueWrap}>
                  <Text style={styles.commissionValue}>
                    {quote.driver_currency_symbol || '$'}{quote.commission?.toFixed(2)}
                  </Text>
                  {quote.driver_currency && quote.driver_currency !== 'ZAR' && typeof quote.commission_zar === 'number' && (
                    <Text style={styles.zarBracket}>
                      (ZAR {Number(quote.commission_zar).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                    </Text>
                  )}
                </View>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Driver Earnings:</Text>
                <View style={styles.detailValueWrap}>
                  <Text style={styles.earningsValue}>
                    {quote.driver_currency_symbol || '$'}{quote.driver_earnings?.toFixed(2)}
                  </Text>
                  {quote.driver_currency && quote.driver_currency !== 'ZAR' && typeof quote.driver_earnings_zar === 'number' && (
                    <Text style={styles.zarBracket}>
                      (ZAR {Number(quote.driver_earnings_zar).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                    </Text>
                  )}
                </View>
              </View>
              {quote.payment_status === 'paid' && quote.paid_amount_local !== undefined && (
                <>
                  <View style={styles.divider} />
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>
                      Customer Paid{quote.user_country ? ` (${quote.user_country})` : ''}:
                    </Text>
                    <View style={styles.detailValueWrap}>
                      <Text style={styles.paidValue}>
                        {quote.user_currency_symbol || 'R'}{Number(quote.paid_amount_local || 0).toFixed(2)}
                        {quote.user_currency && quote.user_currency !== 'ZAR' ? ` ${quote.user_currency}` : ''}
                      </Text>
                      {quote.user_currency && quote.user_currency !== 'ZAR' && quote.paid_amount_zar !== undefined && (
                        <Text style={styles.zarBracket}>
                          (ZAR {Number(quote.paid_amount_zar || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                        </Text>
                      )}
                    </View>
                  </View>
                </>
              )}
            </View>

            {quote.job && (
              <View style={styles.jobDetails}>
                <Text style={styles.jobDetailsTitle}>Job Details</Text>
                <View style={styles.jobLocationRow}>
                  <Feather name="map-pin" size={12} color={COLORS.gray} />
                  <Text style={styles.jobLocation}>{quote.job.pickup_location}</Text>
                </View>
                <View style={styles.jobLocationRow}>
                  <Feather name="flag" size={12} color={COLORS.gray} />
                  <Text style={styles.jobLocation}>{quote.job.dropoff_location}</Text>
                </View>
                {/* Staff Transport extra info — always show for staff transport */}
                {quote.job.item_type === 'staff_transport' && (
                  <View style={styles.staffTransportChips}>
                    <View style={styles.staffChip}>
                      <Feather name="users" size={11} color={COLORS.primary} />
                      <Text style={styles.staffChipText}>
                        {quote.job.number_of_people ? quote.job.number_of_people + ' people' : 'People: N/A'}
                      </Text>
                    </View>
                    <View style={[styles.staffChip, styles.staffChipFreq]}>
                      <Feather
                        name={quote.job.payment_frequency === 'weekly' ? 'calendar' : 'repeat'}
                        size={11}
                        color={COLORS.white}
                      />
                      <Text style={[styles.staffChipText, styles.staffChipFreqText]}>
                        {quote.job.payment_frequency === 'weekly'
                          ? 'Weekly'
                          : quote.job.payment_frequency === 'monthly'
                          ? 'Monthly'
                          : 'Freq: N/A'}
                      </Text>
                    </View>
                  </View>
                )}
                {/* Per-person pickups */}
                {quote.job.item_type === 'staff_transport' && Array.isArray(quote.job.pickup_locations) && quote.job.pickup_locations.length > 0 && (
                  <View style={styles.perPersonPickups}>
                    {quote.job.pickup_locations.map((loc: string, i: number) => (
                      <View key={i} style={styles.personPickupRow}>
                        <Text style={styles.personPickupLabel}>{'P' + (i + 1) + ':'}</Text>
                        <Text style={styles.personPickupText}>{loc}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}
          </View>
        ))}

        {visible.length === 0 && !loading && (
          <View style={styles.emptyState}>
            <Feather name="file-text" size={48} color={COLORS.lightGray} />
            <Text style={styles.emptyText}>
              {quotes.length === 0 ? 'No accepted quotes' : 'No quotes match your filters'}
            </Text>
          </View>
        )}
          </>
        )}
      </KeyboardAwareScrollView>

      {/* Country picker modal */}
      <Modal visible={showCountryPicker} transparent animationType="fade" onRequestClose={() => setShowCountryPicker(false)}>
        <TouchableOpacity style={styles.pickerOverlay} activeOpacity={1} onPress={() => setShowCountryPicker(false)}>
          <View style={styles.pickerCard}>
            <Text style={styles.pickerTitle}>Filter by country</Text>
            <ScrollView style={{ maxHeight: 360 }}>
              {countries.map((c) => {
                const active = c === country;
                return (
                  <TouchableOpacity
                    key={c}
                    style={[styles.pickerItem, active && styles.pickerItemActive]}
                    onPress={() => { setCountry(c); setShowCountryPicker(false); }}
                  >
                    <Text style={[styles.pickerItemText, active && styles.pickerItemTextActive]}>
                      {c === 'all' ? 'All Countries' : c}
                    </Text>
                    {active && <Feather name="check" size={16} color={COLORS.primary} />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Sort key picker modal */}
      <Modal visible={showSortPicker} transparent animationType="fade" onRequestClose={() => setShowSortPicker(false)}>
        <TouchableOpacity style={styles.pickerOverlay} activeOpacity={1} onPress={() => setShowSortPicker(false)}>
          <View style={styles.pickerCard}>
            <Text style={styles.pickerTitle}>Sort by</Text>
            {([
              { key: 'date', label: 'Date (most recent)' },
              { key: 'amount_zar', label: 'Amount (ZAR equivalent)' },
              { key: 'job_id', label: 'Job ID' },
            ] as { key: SortKey; label: string }[]).map((opt) => {
              const active = sortKey === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  style={[styles.pickerItem, active && styles.pickerItemActive]}
                  onPress={() => { setSortKey(opt.key); setShowSortPicker(false); }}
                >
                  <Text style={[styles.pickerItemText, active && styles.pickerItemTextActive]}>{opt.label}</Text>
                  {active && <Feather name="check" size={16} color={COLORS.primary} />}
                </TouchableOpacity>
              );
            })}
          </View>
        </TouchableOpacity>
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
  // ─── Filter bar ──────────────────────────────────────────────────
  filterBar: {
    backgroundColor: COLORS.white,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
    gap: 8,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: COLORS.background,
    borderRadius: 20,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: COLORS.black,
    paddingVertical: 0,
  },
  filterRow: { flexDirection: 'row', gap: 8 },
  filterChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.lightGray,
  },
  filterChipText: { flex: 1, fontSize: 12, color: COLORS.black, fontWeight: '500' },
  dirChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: COLORS.primary + '12',
    borderWidth: 1,
    borderColor: COLORS.primary + '40',
  },
  dirChipText: { fontSize: 11, fontWeight: '700', color: COLORS.primary, letterSpacing: 0.4 },
  segRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.background,
    borderRadius: 8,
    padding: 3,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 7,
    alignItems: 'center',
    borderRadius: 6,
  },
  segBtnActive: { backgroundColor: COLORS.primary },
  segBtnText: { fontSize: 12, color: COLORS.darkGray, fontWeight: '500' },
  segBtnTextActive: { color: COLORS.white, fontWeight: '700' },
  clearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  clearBtnText: { color: COLORS.danger, fontSize: 11, fontWeight: '600' },
  // ─── Picker modals ───────────────────────────────────────────────
  pickerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  pickerCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    paddingVertical: 14,
    paddingHorizontal: 6,
    width: '100%',
    maxWidth: 380,
  },
  pickerTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.black,
    marginBottom: 8,
    paddingHorizontal: 12,
  },
  pickerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  pickerItemActive: { backgroundColor: COLORS.primary + '12' },
  pickerItemText: { fontSize: 13, color: COLORS.black },
  pickerItemTextActive: { color: COLORS.primary, fontWeight: '600' },
  countText: {
    fontSize: 14,
    color: COLORS.gray,
    marginBottom: 16,
  },
  quoteCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 12,
  },
  quoteHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  jobInfo: {
    flex: 1,
  },
  jobId: {
    fontSize: 14,
    color: COLORS.gray,
  },
  driverName: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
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
  quoteDetails: {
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
    fontSize: 14,
    color: COLORS.black,
    fontWeight: '600',
  },
  detailValueWrap: {
    alignItems: 'flex-end',
    flexShrink: 1,
    maxWidth: '60%',
  },
  zarBracket: {
    fontSize: 11,
    color: COLORS.gray,
    fontWeight: '500',
    marginTop: 2,
  },
  commissionValue: {
    fontSize: 14,
    color: COLORS.primary,
    fontWeight: '600',
  },
  earningsValue: {
    fontSize: 14,
    color: COLORS.darkGray,
    fontWeight: '500',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.lightGray,
    marginVertical: 8,
  },
  paidValue: {
    fontSize: 14,
    color: COLORS.primary,
    fontWeight: '700',
  },
  detailLabelSmall: {
    fontSize: 12,
    color: COLORS.gray,
  },
  detailValueSmall: {
    fontSize: 12,
    color: COLORS.darkGray,
    fontWeight: '500',
  },
  jobDetails: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
  },
  jobDetailsTitle: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.darkGray,
    marginBottom: 8,
  },
  jobLocationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  jobLocation: {
    flex: 1,
    fontSize: 13,
    color: COLORS.gray,
  },
  staffTransportChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
    marginBottom: 4,
  },
  staffChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primary + '12',
  },
  staffChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.primary,
  },
  staffChipFreq: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  staffChipFreqText: {
    color: COLORS.white,
  },
  perPersonPickups: {
    marginTop: 8,
    gap: 4,
  },
  personPickupRow: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'flex-start',
  },
  personPickupLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.primary,
    minWidth: 20,
    marginTop: 1,
  },
  personPickupText: {
    flex: 1,
    fontSize: 12,
    color: COLORS.gray,
    lineHeight: 16,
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
