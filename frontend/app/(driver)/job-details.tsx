import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Image,
  TextInput,
  Linking,
  RefreshControl,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES, JOB_STATUS_COLORS, JOB_STATUS_LABELS, ITEM_TYPES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { Button } from '../../src/components/Button';
import { Input } from '../../src/components/Input';
import { jobAPI, quoteAPI, chatAPI } from '../../src/services/api';
import { useAuthStore } from '../../src/store/authStore';
import { ImageViewer } from '../../src/components/ImageViewer';

export default function DriverJobDetailsScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams();
  const insets = useSafeAreaInsets();
  const { user } = useAuthStore();
  
  const [job, setJob] = useState<any>(null);
  const [viewerImage, setViewerImage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [quoteAmount, setQuoteAmount] = useState('');
  const [quoteMessage, setQuoteMessage] = useState('');
  const [submittingQuote, setSubmittingQuote] = useState(false);
  const [chatMessage, setChatMessage] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const [editingQuote, setEditingQuote] = useState(false);
  const [cancellingJob, setCancellingJob] = useState(false);
  const [startingJob, setStartingJob] = useState(false);

  const loadJob = async () => {
    try {
      const response = await jobAPI.getOne(id as string);
      setJob(response.data);
    } catch (error) {
      console.error('Error loading job:', error);
      Alert.alert('Error', 'Failed to load job details');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (id) loadJob();
  }, [id]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadJob();
  }, [id]);

  const myQuote = job?.quotes?.find((q: any) => q.driver_id === user?.id);
  const isMyQuoteAccepted = myQuote?.status === 'accepted' || myQuote?.status === 'paid' || myQuote?.status === 'completed';
  const canSubmitQuote = !myQuote && !job?.accepted_quote_id;
  const canChat = job?.payment_status === 'paid' && isMyQuoteAccepted && job?.status !== 'completed';


  const handleCancelJob = () => {
    // Check if pickup date is within 2 days
    if (job?.pickup_date) {
      const pickup = new Date(job.pickup_date);
      const now = new Date();
      const daysUntil = Math.ceil((pickup.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
      if (daysUntil < 2) {
        Alert.alert('Cannot Cancel', 'You cannot cancel a job within 2 days of the pickup date.');
        return;
      }
    }

    Alert.alert(
      'Cancel Job',
      'Are you sure you want to cancel this job? The user will be refunded automatically and the job will be reopened for other drivers.',
      [
        { text: 'No', style: 'cancel' },
        {
          text: 'Yes, Cancel Job',
          style: 'destructive',
          onPress: async () => {
            setCancellingJob(true);
            try {
              const res = await jobAPI.driverCancel(id as string);
              Alert.alert('Job Cancelled', res.data.message || 'Job cancelled successfully');
              router.back();
            } catch (error: any) {
              Alert.alert('Error', error.response?.data?.detail || 'Failed to cancel job');
            } finally {
              setCancellingJob(false);
            }
          },
        },
      ]
    );
  };

  const handleStartJob = () => {
    Alert.alert(
      'Start Job',
      'Confirm that you are starting this job now. The customer will be notified.',
      [
        { text: 'Not Yet', style: 'cancel' },
        {
          text: 'Yes, Start Job',
          onPress: async () => {
            setStartingJob(true);
            try {
              await jobAPI.driverStart(id as string);
              Alert.alert('Job Started', 'The customer has been notified that you have started the job.');
              loadJob();
            } catch (error: any) {
              Alert.alert('Error', error.response?.data?.detail || 'Failed to start job');
            } finally {
              setStartingJob(false);
            }
          },
        },
      ]
    );
  };

  const handleSubmitQuote = async () => {
    const amount = parseFloat(quoteAmount);
    if (isNaN(amount) || amount <= 0) {
      Alert.alert('Error', 'Please enter a valid amount');
      return;
    }

    const commission = amount * 0.08;
    const earnings = amount - commission;

    Alert.alert(
      'Confirm Quote',
      `Quote Amount: ${job?.currency_symbol}${amount.toFixed(2)}\n8% Commission: ${job?.currency_symbol}${commission.toFixed(2)}\nYour Earnings: ${job?.currency_symbol}${earnings.toFixed(2)}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Submit',
          onPress: async () => {
            setSubmittingQuote(true);
            try {
              await quoteAPI.create({
                job_id: id,
                amount,
                message: quoteMessage,
              });
              Alert.alert('Success', 'Quote submitted successfully!');
              setQuoteAmount('');
              setQuoteMessage('');
              loadJob();
            } catch (error: any) {
              Alert.alert('Error', error.response?.data?.detail || 'Failed to submit quote');
            } finally {
              setSubmittingQuote(false);
            }
          },
        },
      ]
    );
  };

  const handleUpdateQuote = async () => {
    const amount = parseFloat(quoteAmount);
    if (isNaN(amount) || amount <= 0) {
      Alert.alert('Error', 'Please enter a valid amount');
      return;
    }

    setSubmittingQuote(true);
    try {
      await quoteAPI.update(myQuote.id, {
        amount,
        message: quoteMessage,
      });
      Alert.alert('Success', 'Quote updated successfully!');
      setEditingQuote(false);
      loadJob();
    } catch (error: any) {
      Alert.alert('Error', error.response?.data?.detail || 'Failed to update quote');
    } finally {
      setSubmittingQuote(false);
    }
  };

  const handleSendMessage = async () => {
    if (!chatMessage.trim()) return;
    
    setSendingMessage(true);
    try {
      await chatAPI.send(id as string, chatMessage);
      setChatMessage('');
      loadJob();
    } catch (error: any) {
      Alert.alert('Error', error.response?.data?.detail || 'Failed to send message');
    } finally {
      setSendingMessage(false);
    }
  };

  if (loading || !job) {
    return (
      <View style={styles.container}>
        <Header title="Job Details" showBack />
        <View style={styles.loadingContainer}>
          <Text>Loading...</Text>
        </View>
      </View>
    );
  }

  const itemType = ITEM_TYPES.find((i) => i.id === job.item_type);

  return (
    <View style={styles.container}>
      <Header title="Job Details" showBack />
      
      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 100 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
      >
        {/* Job Info Card */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.itemTypeIcon}>
              <Feather name={itemType?.icon as any || 'package'} size={24} color={COLORS.primary} />
            </View>
            <View style={styles.itemTypeInfo}>
              <Text style={styles.itemTypeLabel}>{itemType?.label || job.item_type}</Text>
              <Text style={styles.jobId}>Job #{job.id?.slice(0, 8)}</Text>
            </View>
          </View>

          <View style={styles.divider} />

          {/* Locations */}
          <View style={styles.locationSection}>
            <View style={styles.locationRow}>
              <Feather name="map-pin" size={18} color={COLORS.primary} />
              <View style={styles.locationInfo}>
                <Text style={styles.locationLabel}>Pickup</Text>
                <Text style={styles.locationText}>{job.pickup_location}</Text>
              </View>
            </View>
            <View style={styles.locationLine} />
            <View style={styles.locationRow}>
              <Feather name="flag" size={18} color={COLORS.danger} />
              <View style={styles.locationInfo}>
                <Text style={styles.locationLabel}>Drop-off</Text>
                <Text style={styles.locationText}>{job.dropoff_location}</Text>
              </View>
            </View>
          </View>

          <View style={styles.divider} />

          {/* Details */}
          <View style={styles.detailsGrid}>
            <View style={styles.detailItem}>
              <Feather name="calendar" size={16} color={COLORS.gray} />
              <Text style={styles.detailText}>{job.pickup_date}</Text>
            </View>
            <View style={styles.detailItem}>
              <Feather name="clock" size={16} color={COLORS.gray} />
              <Text style={styles.detailText}>{job.pickup_time}</Text>
            </View>
            <View style={styles.detailItem}>
              <Feather name="truck" size={16} color={COLORS.gray} />
              <Text style={styles.detailText}>{job.vehicle_type}</Text>
            </View>
            {job.is_fragile && (
              <View style={[styles.detailItem, styles.fragileItem]}>
                <Feather name="alert-triangle" size={16} color={COLORS.warning} />
                <Text style={[styles.detailText, { color: COLORS.warning }]}>Fragile</Text>
              </View>
            )}
          </View>

          {job.additional_info && (
            <View style={styles.additionalInfo}>
              <Text style={styles.additionalLabel}>Additional Info:</Text>
              <Text style={styles.additionalText}>{job.additional_info}</Text>
            </View>
          )}

          {/* Trip Details (Bus / Small Vehicle) */}
          {(job.trip_type || job.number_of_people || job.trip_direction) && (
            <View style={styles.tripDetailsSection}>
              <View style={styles.tripDetailsHeader}>
                <Feather name="navigation" size={16} color={COLORS.primary} />
                <Text style={styles.tripDetailsTitle}>Trip Details</Text>
              </View>
              <View style={styles.tripGrid}>
                {job.trip_type && (
                  <View style={styles.tripItem}>
                    <Feather name="map" size={14} color={COLORS.gray} />
                    <Text style={styles.tripItemLabel}>Trip Type</Text>
                    <Text style={styles.tripItemValue}>
                      {job.trip_type === 'short_trip' ? 'Short Trip' : 'Long Distance Trip'}
                    </Text>
                  </View>
                )}
                {job.number_of_people && (
                  <View style={styles.tripItem}>
                    <Feather name="users" size={14} color={COLORS.gray} />
                    <Text style={styles.tripItemLabel}>People</Text>
                    <Text style={styles.tripItemValue}>{job.number_of_people}</Text>
                  </View>
                )}
                {job.trip_direction && (
                  <View style={styles.tripItem}>
                    <Feather name="repeat" size={14} color={COLORS.gray} />
                    <Text style={styles.tripItemLabel}>Direction</Text>
                    <Text style={styles.tripItemValue}>
                      {job.trip_direction === 'one_way' ? 'One Way' : 'Return Trip'}
                    </Text>
                  </View>
                )}
                {job.travel_days && (
                  <View style={styles.tripItem}>
                    <Feather name="sun" size={14} color={COLORS.gray} />
                    <Text style={styles.tripItemLabel}>Days</Text>
                    <Text style={styles.tripItemValue}>{job.travel_days}</Text>
                  </View>
                )}
              </View>
              {job.return_date && (
                <View style={styles.returnDateRow}>
                  <Feather name="calendar" size={14} color={COLORS.primary} />
                  <Text style={styles.returnDateText}>Return Date: {job.return_date}</Text>
                </View>
              )}
              {job.special_requests && (
                <View style={styles.specialRequestsBox}>
                  <Text style={styles.specialRequestsLabel}>Special Requests</Text>
                  <Text style={styles.specialRequestsText}>{job.special_requests}</Text>
                </View>
              )}
            </View>
          )}
        </View>

        {/* Photos */}
        {job.photos?.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Photos</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {job.photos.map((photo: string, index: number) => (
                <TouchableOpacity key={index} onPress={() => setViewerImage(photo)} activeOpacity={0.8}>
                  <Image source={{ uri: photo }} style={styles.photo} />
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        {/* My Quote Status */}
        {myQuote && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Your Quote</Text>
            <View style={styles.myQuoteInfo}>
              <View style={styles.quoteAmountRow}>
                <Text style={styles.quoteLabel}>Amount</Text>
                <Text style={styles.quoteAmountValue}>
                  {job.currency_symbol}{myQuote.amount?.toFixed(2)}
                </Text>
              </View>
              <View style={styles.quoteAmountRow}>
                <Text style={styles.quoteLabel}>8% Commission</Text>
                <Text style={styles.commissionValue}>-{job.currency_symbol}{myQuote.commission?.toFixed(2)}</Text>
              </View>
              <View style={styles.quoteAmountRow}>
                <Text style={styles.quoteLabel}>Your Earnings</Text>
                <Text style={styles.earningsValue}>
                  {job.currency_symbol}{myQuote.driver_earnings?.toFixed(2)}
                </Text>
              </View>
              <View style={[
                styles.quoteStatusBadge,
                { backgroundColor: myQuote.status === 'accepted' || myQuote.status === 'paid' ? COLORS.primary : COLORS.warning }
              ]}>
                <Text style={styles.quoteStatusText}>
                  {myQuote.status === 'paid' ? 'Paid' : myQuote.status === 'accepted' ? 'Accepted - Awaiting Payment' : 'Pending'}
                </Text>
              </View>
            </View>
            {myQuote.status === 'pending' && !editingQuote && (
              <Button
                title="Modify Quote"
                variant="outline"
                onPress={() => {
                  setQuoteAmount(myQuote.amount.toString());
                  setQuoteMessage(myQuote.message || '');
                  setEditingQuote(true);
                }}
              />
            )}
          </View>
        )}

        {/* Submit/Edit Quote */}
        {(canSubmitQuote || editingQuote) && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              {editingQuote ? 'Modify Quote' : 'Submit Quote'}
            </Text>

            {/* Cancellation Policy Notice */}
            {!editingQuote && (
              <View style={styles.cancellationNotice}>
                <Feather name="info" size={16} color={COLORS.warning} />
                <Text style={styles.cancellationNoticeText}>
                  Once assigned, you may cancel a job at any time — except within 2 days of the pickup date. Cancelling will automatically refund the customer and reopen the job for other drivers.
                </Text>
              </View>
            )}

            <Input
              label={`Quote Amount (${job.currency_symbol})`}
              placeholder="Enter your quote"
              value={quoteAmount}
              onChangeText={setQuoteAmount}
              keyboardType="numeric"
              leftIcon="dollar-sign"
            />
            <Input
              label="Message (Optional)"
              placeholder="Add a message to the customer"
              value={quoteMessage}
              onChangeText={setQuoteMessage}
              multiline
              style={{ height: 80, textAlignVertical: 'top' }}
            />
            
            {quoteAmount && parseFloat(quoteAmount) > 0 && (
              <View style={styles.quotePreview}>
                <Text style={styles.quotePreviewTitle}>Quote Summary</Text>
                <View style={styles.quotePreviewRow}>
                  <Text>Quote Amount:</Text>
                  <Text>{job.currency_symbol}{parseFloat(quoteAmount).toFixed(2)}</Text>
                </View>
                <View style={styles.quotePreviewRow}>
                  <Text>8% Commission:</Text>
                  <Text style={{ color: COLORS.danger }}>-{job.currency_symbol}{(parseFloat(quoteAmount) * 0.08).toFixed(2)}</Text>
                </View>
                <View style={[styles.quotePreviewRow, styles.quotePreviewTotal]}>
                  <Text style={{ fontWeight: '600' }}>Your Earnings:</Text>
                  <Text style={{ fontWeight: '600', color: COLORS.primary }}>
                    {job.currency_symbol}{(parseFloat(quoteAmount) * 0.92).toFixed(2)}
                  </Text>
                </View>
              </View>
            )}

            <View style={styles.quoteButtons}>
              {editingQuote && (
                <Button
                  title="Cancel"
                  variant="outline"
                  onPress={() => setEditingQuote(false)}
                  style={styles.quoteButton}
                />
              )}
              <Button
                title={editingQuote ? 'Update Quote' : 'Submit Quote'}
                onPress={editingQuote ? handleUpdateQuote : handleSubmitQuote}
                loading={submittingQuote}
                style={editingQuote ? styles.quoteButton : undefined}
              />
            </View>
          </View>
        )}

        {/* Chat Section (after payment) */}
        {canChat && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Chat with Customer</Text>
            <View style={styles.chatContainer}>
              {job.messages?.map((msg: any, index: number) => (
                <View
                  key={index}
                  style={[
                    styles.messageBubble,
                    msg.sender_id === user?.id ? styles.myMessage : styles.theirMessage,
                  ]}
                >
                  <Text style={styles.messageSender}>{msg.sender_name}</Text>
                  <Text style={styles.messageText}>{msg.message}</Text>
                </View>
              ))}
            </View>
            <View style={styles.chatInput}>
              <TextInput
                style={styles.chatTextInput}
                placeholder="Type a message..."
                value={chatMessage}
                onChangeText={setChatMessage}
              />
              <TouchableOpacity
                style={styles.sendButton}
                onPress={handleSendMessage}
                disabled={sendingMessage}
              >
                <Feather name="send" size={20} color={COLORS.white} />
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Payment Confirmation */}
        {myQuote?.status === 'paid' && job.status !== 'completed' && (
          <View style={styles.paymentConfirmation}>
            <Feather name="check-circle" size={24} color={COLORS.primary} />
            <View style={styles.paymentConfirmationText}>
              <Text style={styles.paymentTitle}>Payment Confirmed!</Text>
              <Text style={styles.paymentSubtitle}>
                {job.currency_symbol}{myQuote.driver_earnings?.toFixed(2)} added to pending balance.
                Will be released after job completion.
              </Text>
            </View>
          </View>
        )}

        {/* Start Job Button — visible when paid, not started, not completed */}
        {myQuote?.status === 'paid' && !job.job_started && job.status !== 'completed' && (
          <TouchableOpacity
            style={styles.startJobBtn}
            onPress={handleStartJob}
            disabled={startingJob}
            activeOpacity={0.7}
          >
            <Feather name="play-circle" size={22} color={COLORS.white} />
            <Text style={styles.startJobText}>
              {startingJob ? 'Starting...' : 'Start Job'}
            </Text>
          </TouchableOpacity>
        )}

        {/* Job Started Confirmation */}
        {job.job_started && job.status !== 'completed' && isMyQuoteAccepted && (
          <View style={styles.startedConfirmation}>
            <Feather name="play-circle" size={20} color={COLORS.info} />
            <Text style={styles.startedText}>Job is in progress</Text>
          </View>
        )}

        {/* Call Customer Button (after payment or when reported late) */}
        {(job.payment_status === 'paid' || job.reported_late) && job.job_poster?.phone && (
          <View style={styles.callSection}>
            <Text style={styles.callSectionTitle}>Customer Contact</Text>
            <Text style={styles.callSectionName}>
              {job.job_poster.full_name} {job.job_poster.surname}
            </Text>
            <Text style={styles.callSectionPhone}>{job.job_poster.phone}</Text>
            <TouchableOpacity
              style={styles.callButton}
              onPress={() => Linking.openURL(`tel:${job.job_poster.phone}`)}
              activeOpacity={0.7}
            >
              <Feather name="phone-call" size={20} color={COLORS.white} />
              <Text style={styles.callButtonText}>Call Customer</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Cancel Job Button — only when assigned/paid and not completed */}
        {isMyQuoteAccepted && job.status !== 'completed' && (
          <TouchableOpacity
            style={styles.cancelJobBtn}
            onPress={handleCancelJob}
            disabled={cancellingJob}
            activeOpacity={0.7}
          >
            <Feather name="x-circle" size={20} color={COLORS.danger} />
            <Text style={styles.cancelJobText}>
              {cancellingJob ? 'Cancelling...' : 'Cancel Job'}
            </Text>
          </TouchableOpacity>
        )}

        {/* Completed Message */}
        {job.status === 'completed' && isMyQuoteAccepted && (
          <View style={styles.completedMessage}>
            <Feather name="check-circle" size={24} color={COLORS.primary} />
            <Text style={styles.completedText}>
              Job has been marked complete. Payment released to available balance.
            </Text>
          </View>
        )}
      </ScrollView>

      {/* Full Screen Image Viewer */}
      <ImageViewer
        visible={!!viewerImage}
        imageUri={viewerImage || ''}
        onClose={() => setViewerImage(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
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
  card: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 16,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  itemTypeIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.primaryLight + '30',
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemTypeInfo: {
    marginLeft: 12,
  },
  itemTypeLabel: {
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.black,
  },
  jobId: {
    fontSize: 13,
    color: COLORS.gray,
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.lightGray,
    marginVertical: 16,
  },
  locationSection: {
    gap: 8,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  locationLine: {
    width: 2,
    height: 20,
    backgroundColor: COLORS.lightGray,
    marginLeft: 8,
  },
  locationInfo: {
    flex: 1,
  },
  locationLabel: {
    fontSize: 12,
    color: COLORS.gray,
    marginBottom: 2,
  },
  locationText: {
    fontSize: 14,
    color: COLORS.darkGray,
  },
  detailsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
  },
  detailItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  detailText: {
    fontSize: 14,
    color: COLORS.darkGray,
    textTransform: 'capitalize',
  },
  fragileItem: {
    backgroundColor: COLORS.warning + '15',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  additionalInfo: {
    marginTop: 16,
    padding: 12,
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius,
  },
  additionalLabel: {
    fontSize: 12,
    color: COLORS.gray,
    marginBottom: 4,
  },
  additionalText: {
    fontSize: 14,
    color: COLORS.darkGray,
  },
  tripDetailsSection: {
    marginTop: 12,
    backgroundColor: COLORS.primary + '08',
    borderRadius: SIZES.radius,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.primary + '20',
  },
  tripDetailsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  tripDetailsTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.primary,
  },
  tripGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tripItem: {
    width: '47%',
    backgroundColor: COLORS.white,
    borderRadius: 8,
    padding: 10,
    gap: 4,
  },
  tripItemLabel: {
    fontSize: 11,
    color: COLORS.gray,
  },
  tripItemValue: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.black,
  },
  returnDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    backgroundColor: COLORS.white,
    borderRadius: 8,
    padding: 10,
  },
  returnDateText: {
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.primary,
  },
  specialRequestsBox: {
    marginTop: 10,
    backgroundColor: COLORS.white,
    borderRadius: 8,
    padding: 10,
  },
  specialRequestsLabel: {
    fontSize: 11,
    color: COLORS.gray,
    marginBottom: 4,
  },
  specialRequestsText: {
    fontSize: 13,
    color: COLORS.darkGray,
    lineHeight: 18,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 12,
  },
  photo: {
    width: 150,
    height: 150,
    borderRadius: SIZES.radius,
    marginRight: 12,
  },
  myQuoteInfo: {
    marginBottom: 16,
  },
  quoteAmountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  quoteLabel: {
    fontSize: 14,
    color: COLORS.gray,
  },
  quoteAmountValue: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
  },
  commissionValue: {
    fontSize: 14,
    color: COLORS.danger,
  },
  earningsValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: COLORS.primary,
  },
  quoteStatusBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    marginTop: 8,
  },
  quoteStatusText: {
    fontSize: 13,
    color: COLORS.white,
    fontWeight: '600',
  },
  quotePreview: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius,
    padding: 16,
    marginBottom: 16,
  },
  quotePreviewTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 12,
  },
  quotePreviewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  quotePreviewTotal: {
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
    paddingTop: 8,
    marginTop: 4,
  },
  quoteButtons: {
    flexDirection: 'row',
    gap: 12,
  },
  quoteButton: {
    flex: 1,
  },
  chatContainer: {
    maxHeight: 200,
    marginBottom: 12,
  },
  messageBubble: {
    maxWidth: '80%',
    padding: 12,
    borderRadius: SIZES.radius,
    marginBottom: 8,
  },
  myMessage: {
    alignSelf: 'flex-end',
    backgroundColor: COLORS.primary,
  },
  theirMessage: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.lightGray,
  },
  messageSender: {
    fontSize: 11,
    color: COLORS.gray,
    marginBottom: 4,
  },
  messageText: {
    fontSize: 14,
    color: COLORS.black,
  },
  chatInput: {
    flexDirection: 'row',
    gap: 12,
  },
  chatTextInput: {
    flex: 1,
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 14,
  },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paymentConfirmation: {
    flexDirection: 'row',
    backgroundColor: COLORS.primaryLight + '20',
    borderRadius: SIZES.radius,
    padding: 16,
    gap: 12,
  },
  paymentConfirmationText: {
    flex: 1,
  },
  paymentTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.primary,
  },
  paymentSubtitle: {
    fontSize: 13,
    color: COLORS.primary,
    marginTop: 4,
  },
  completedMessage: {
    flexDirection: 'row',
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius,
    padding: 16,
    gap: 12,
    alignItems: 'center',
  },
  completedText: {
    flex: 1,
    fontSize: 14,
    color: COLORS.white,
    fontWeight: '500',
  },
  callSection: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radius,
    padding: 16,
    marginBottom: 16,
    alignItems: 'center',
  },
  callSectionTitle: {
    fontSize: 12,
    color: COLORS.gray,
    marginBottom: 4,
  },
  callSectionName: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 4,
  },
  callSectionPhone: {
    fontSize: 14,
    color: COLORS.gray,
    marginBottom: 12,
  },
  callButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius,
    paddingVertical: 14,
    paddingHorizontal: 32,
    gap: 10,
    width: '100%',
  },
  callButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.white,
  },
  cancellationNotice: {
    flexDirection: 'row',
    backgroundColor: COLORS.warning + '15',
    borderRadius: SIZES.radius,
    padding: 12,
    marginBottom: 16,
    gap: 10,
    alignItems: 'flex-start',
    borderLeftWidth: 3,
    borderLeftColor: COLORS.warning,
  },
  cancellationNoticeText: {
    flex: 1,
    fontSize: 12.5,
    color: COLORS.darkGray,
    lineHeight: 18,
  },
  startJobBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius,
    paddingVertical: 16,
    marginBottom: 12,
    gap: 10,
  },
  startJobText: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.white,
  },
  startedConfirmation: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.info + '15',
    borderRadius: SIZES.radius,
    paddingVertical: 12,
    marginBottom: 12,
    gap: 8,
  },
  startedText: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.info,
  },
  cancelJobBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: COLORS.danger,
    borderRadius: SIZES.radius,
    paddingVertical: 14,
    marginBottom: 16,
    gap: 8,
  },
  cancelJobText: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.danger,
  },
});
