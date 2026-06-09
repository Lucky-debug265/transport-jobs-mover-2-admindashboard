import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { adminAPI } from '../../src/services/api';

export default function AcceptedQuotesScreen() {
  const insets = useSafeAreaInsets();
  const [quotes, setQuotes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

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

  return (
    <View style={styles.container}>
      <Header title="Accepted Quotes" showBack />
      
      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
      >
        <Text style={styles.countText}>{quotes.length} accepted quotes</Text>
        
        {quotes.map((quote, index) => (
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
                <Text style={styles.detailLabel}>8% Commission:</Text>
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
                <Text style={styles.jobLocation}>
                  <Feather name="map-pin" size={12} color={COLORS.gray} /> {quote.job.pickup_location}
                </Text>
                <Text style={styles.jobLocation}>
                  <Feather name="flag" size={12} color={COLORS.gray} /> {quote.job.dropoff_location}
                </Text>
              </View>
            )}
          </View>
        ))}

        {quotes.length === 0 && !loading && (
          <View style={styles.emptyState}>
            <Feather name="file-text" size={48} color={COLORS.lightGray} />
            <Text style={styles.emptyText}>No accepted quotes</Text>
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
  jobLocation: {
    fontSize: 13,
    color: COLORS.gray,
    marginBottom: 4,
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
