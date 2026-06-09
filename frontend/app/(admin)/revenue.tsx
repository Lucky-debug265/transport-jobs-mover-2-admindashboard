import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Dimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { adminAPI } from '../../src/services/api';

const { width } = Dimensions.get('window');

interface CountryRevenue {
  country: string;
  currency: string;
  currency_symbol: string;
  total_commission: number;
  total_commission_zar?: number;
  transaction_count: number;
}

interface Transaction {
  id: string;
  job_id: string;
  commission: number;
  commission_zar?: number;
  country: string;
  currency: string;
  currency_symbol: string;
  payment_method: string;
  user_name: string;
  item_type: string;
  created_at: string;
}

interface RevenueData {
  total_revenue: number;
  total_revenue_zar?: number;
  countries: CountryRevenue[];
  transactions: Transaction[];
}

const ITEM_TYPE_LABELS: Record<string, string> = {
  furniture_moving: 'Furniture',
  office_equipment: 'Office Equipment',
  boxes: 'Boxes',
  appliances: 'Appliances',
  vehicle_transport: 'Vehicle Transport',
  construction: 'Construction',
  garden_waste: 'Garden Waste',
  rubble_removal: 'Rubble Removal',
};

export default function RevenueScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [data, setData] = useState<RevenueData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [expandedCountry, setExpandedCountry] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const response = await adminAPI.getRevenue();
      setData(response.data);
    } catch (error) {
      console.error('Error loading revenue:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadData();
  }, []);

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  const getCountryTransactions = (country: string) => {
    return data?.transactions.filter((t) => t.country === country) || [];
  };

  if (loading) {
    return (
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
          <TouchableOpacity onPress={() => router.back()}>
            <Feather name="arrow-left" size={24} color={COLORS.white} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Platform Revenue</Text>
          <View style={{ width: 24 }} />
        </View>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={() => router.back()}>
          <Feather name="arrow-left" size={24} color={COLORS.white} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Platform Revenue</Text>
        <TouchableOpacity onPress={onRefresh}>
          <Feather name="refresh-cw" size={22} color={COLORS.white} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />
        }
      >
        {/* Total Revenue Summary */}
        <View style={styles.totalCard}>
          <View style={styles.totalIconWrap}>
            <Feather name="trending-up" size={28} color={COLORS.white} />
          </View>
          <Text style={styles.totalLabel}>Total Commission Earned</Text>
          <Text style={styles.totalAmount}>
            {data?.countries.length === 1
              ? `${data.countries[0].currency_symbol}${data.total_revenue.toFixed(2)}`
              : `ZAR ${(data?.total_revenue_zar ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          </Text>
          {data && data.countries.length === 1 && data.countries[0].currency !== 'ZAR' && typeof data.total_revenue_zar === 'number' && (
            <Text style={styles.totalZarHint}>
              ≈ ZAR {data.total_revenue_zar.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </Text>
          )}
          <Text style={styles.totalSub}>
            8% commission from {data?.transactions.length || 0} job{(data?.transactions.length || 0) !== 1 ? 's' : ''} across {data?.countries.length || 0} {(data?.countries.length || 0) !== 1 ? 'countries' : 'country'}
          </Text>
        </View>

        {/* Country Breakdown */}
        <Text style={styles.sectionTitle}>Revenue by Country</Text>

        {data?.countries.length === 0 && (
          <View style={styles.emptyState}>
            <Feather name="inbox" size={48} color={COLORS.gray} />
            <Text style={styles.emptyText}>No revenue recorded yet</Text>
          </View>
        )}

        {data?.countries.map((country) => {
          const isExpanded = expandedCountry === country.country;
          const transactions = getCountryTransactions(country.country);

          return (
            <View key={country.country} style={styles.countryCard}>
              <TouchableOpacity
                style={styles.countryHeader}
                onPress={() =>
                  setExpandedCountry(isExpanded ? null : country.country)
                }
                activeOpacity={0.7}
              >
                <View style={styles.countryLeft}>
                  <View style={styles.countryFlag}>
                    <Text style={styles.countryFlagText}>
                      {country.currency}
                    </Text>
                  </View>
                  <View style={styles.countryInfo}>
                    <Text style={styles.countryName}>{country.country}</Text>
                    <Text style={styles.countryMeta}>
                      {country.transaction_count} transaction{country.transaction_count !== 1 ? 's' : ''} · {country.currency}
                    </Text>
                  </View>
                </View>
                <View style={styles.countryRight}>
                  <Text style={styles.countryAmount}>
                    {country.currency_symbol}{country.total_commission.toFixed(2)}
                  </Text>
                  {country.currency !== 'ZAR' && typeof country.total_commission_zar === 'number' && (
                    <Text style={styles.countryAmountZar}>
                      (ZAR {country.total_commission_zar.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                    </Text>
                  )}
                  <Feather
                    name={isExpanded ? 'chevron-up' : 'chevron-down'}
                    size={20}
                    color={COLORS.gray}
                  />
                </View>
              </TouchableOpacity>

              {/* Expanded Transactions */}
              {isExpanded && (
                <View style={styles.transactionList}>
                  <View style={styles.transactionDivider} />
                  {transactions.map((txn, idx) => (
                    <View
                      key={txn.id}
                      style={[
                        styles.transactionRow,
                        idx === transactions.length - 1 && { borderBottomWidth: 0 },
                      ]}
                    >
                      <View style={styles.txnLeft}>
                        <View style={styles.txnIconWrap}>
                          <Feather name="dollar-sign" size={14} color={COLORS.primary} />
                        </View>
                        <View style={styles.txnInfo}>
                          <Text style={styles.txnUser}>{txn.user_name}</Text>
                          <Text style={styles.txnMeta}>
                            {ITEM_TYPE_LABELS[txn.item_type] || txn.item_type} · {txn.payment_method === 'wallet' ? 'Wallet' : 'Paystack'}
                          </Text>
                          <Text style={styles.txnDate}>{formatDate(txn.created_at)}</Text>
                        </View>
                      </View>
                      <View style={styles.txnAmountWrap}>
                        <Text style={styles.txnAmount}>
                          {txn.currency_symbol}{txn.commission.toFixed(2)}
                        </Text>
                        {txn.currency !== 'ZAR' && typeof txn.commission_zar === 'number' && (
                          <Text style={styles.txnAmountZar}>
                            (ZAR {txn.commission_zar.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                          </Text>
                        )}
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    backgroundColor: COLORS.secondary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: COLORS.white,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
  },
  totalCard: {
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radiusLg,
    padding: 24,
    alignItems: 'center',
    marginBottom: 24,
  },
  totalIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  totalLabel: {
    fontSize: 14,
    color: COLORS.white,
    opacity: 0.9,
  },
  totalAmount: {
    fontSize: 34,
    fontWeight: 'bold',
    color: COLORS.white,
    marginTop: 4,
  },
  totalSub: {
    fontSize: 12,
    color: COLORS.white,
    opacity: 0.75,
    marginTop: 6,
    textAlign: 'center',
  },
  totalZarHint: {
    fontSize: 13,
    color: COLORS.white,
    opacity: 0.85,
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 12,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  emptyText: {
    fontSize: 14,
    color: COLORS.gray,
    marginTop: 12,
  },
  countryCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    marginBottom: 12,
    overflow: 'hidden',
  },
  countryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
  },
  countryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  countryFlag: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.primary + '15',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  countryFlagText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  countryInfo: {
    flex: 1,
  },
  countryName: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.black,
  },
  countryMeta: {
    fontSize: 12,
    color: COLORS.gray,
    marginTop: 2,
  },
  countryRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  countryAmount: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.primary,
  },
  countryAmountZar: {
    fontSize: 11,
    color: COLORS.gray,
    fontWeight: '500',
    marginTop: 1,
  },
  transactionList: {
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  transactionDivider: {
    height: 1,
    backgroundColor: COLORS.lightGray,
    marginBottom: 8,
  },
  transactionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  txnLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  txnIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.primary + '12',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  txnInfo: {
    flex: 1,
  },
  txnUser: {
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.black,
  },
  txnMeta: {
    fontSize: 11,
    color: COLORS.gray,
    marginTop: 1,
  },
  txnDate: {
    fontSize: 11,
    color: COLORS.gray,
    marginTop: 1,
  },
  txnAmount: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.primary,
    marginLeft: 8,
  },
  txnAmountWrap: {
    alignItems: 'flex-end',
    marginLeft: 8,
  },
  txnAmountZar: {
    fontSize: 10,
    color: COLORS.gray,
    marginTop: 1,
  },
});
