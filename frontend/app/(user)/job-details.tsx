import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  TextInput,
  Linking,
  RefreshControl,
  AppState,
  Platform,
  ActivityIndicator,
  Modal,
  ScrollView,
} from 'react-native';
import { Image } from 'expo-image';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES, JOB_STATUS_COLORS, JOB_STATUS_LABELS, ITEM_TYPES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { Button } from '../../src/components/Button';
import { QuoteCard } from '../../src/components/QuoteCard';
import { jobAPI, quoteAPI, paymentAPI, chatAPI, userAPI, locationAPI } from '../../src/services/api';
import { subscribeToRoom } from '../../src/services/socket';
import { useAuthStore } from '../../src/store/authStore';
import { ImageViewer } from '../../src/components/ImageViewer';
import { ReportProblemModal } from '../../src/components/ReportProblemModal';
import { CurrencySelector, Currency } from '../../src/components/CurrencySelector';
import { convertBetween, rateToZar } from '../../src/services/exchangeRate';
import { LiveTrackingMap, LatLng } from '../../src/components/LiveTrackingMap';
import * as WebBrowser from 'expo-web-browser';
import AsyncStorage from '@react-native-async-storage/async-storage';

export default function JobDetailsScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams();
  const insets = useSafeAreaInsets();
  const { user } = useAuthStore();
  
  const [job, setJob] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [chatMessage, setChatMessage] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const [showRating, setShowRating] = useState(false);
  const [rating, setRating] = useState(5);
  const [ratingComment, setRatingComment] = useState('');
  const [paymentProcessing, setPaymentProcessing] = useState(false);
  const [paymentSuccess, setPaymentSuccess] = useState(false);
  const [showLateModal, setShowLateModal] = useState(false);
  const [lateActionLoading, setLateActionLoading] = useState(false);
  const [showRefundConfirm, setShowRefundConfirm] = useState(false);
  const [refundInfo, setRefundInfo] = useState({ amount: 0, currency_symbol: '$' });
  const [walletBalance, setWalletBalance] = useState(0);
  const [walletPaymentLoading, setWalletPaymentLoading] = useState(false);
  // Multi-currency display (per-user-profile). The actual Paystack charge is
  // always in ZAR; the user just sees their local price next to it.
  const userCurrency = user?.currency || 'ZAR';
  const userCurrencySymbol = user?.currency_symbol || 'R';
  const [displayCurrency, setDisplayCurrency] = useState<Currency>('USD');
  const [localPrice, setLocalPrice] = useState<number | undefined>(undefined);
  const [zarPrice, setZarPrice] = useState<number | undefined>(undefined);
  const [usdZarRate, setUsdZarRate] = useState<number | undefined>(undefined);

  // Re-compute the user-currency display whenever the accepted quote changes.
  useEffect(() => {
    let cancelled = false;
    const aq = job?.quotes?.find(
      (q: any) => q.status === 'accepted' || q.status === 'paid' || q.status === 'completed'
    );
    const amount = aq?.amount;
    if (!amount) {
      setLocalPrice(undefined);
      setZarPrice(undefined);
      return;
    }
    const driverCurrency = aq?.driver_currency || 'ZAR';
    (async () => {
      try {
        const [local, zar, usdR] = await Promise.all([
          convertBetween(amount, driverCurrency, userCurrency),
          convertBetween(amount, driverCurrency, 'ZAR'),
          rateToZar('USD'),
        ]);
        if (!cancelled) {
          setLocalPrice(local);
          setZarPrice(zar);
          setUsdZarRate(usdR);
        }
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, [job, userCurrency]);
  const [reportedLateAt, setReportedLateAt] = useState<string | null>(null);
  const [viewerImage, setViewerImage] = useState<string | null>(null);
  const [showReportProblem, setShowReportProblem] = useState(false);
  // Drop-off completion prompt — shown once when the driver has uploaded
  // their drop-off proof photos. Dismissals are remembered per-job so we
  // don't nag the user on every screen open.
  const [showDropoffPrompt, setShowDropoffPrompt] = useState(false);
  const [dropoffPromptHandled, setDropoffPromptHandled] = useState(false);
  const [markingComplete, setMarkingComplete] = useState(false);

  // ── Live tracking (user view) ──────────────────────────────────────────
  const [driverLiveLocation, setDriverLiveLocation] = useState<LatLng | null>(null);
  const [dropoffCoords, setDropoffCoords] = useState<LatLng | null>(null);
  const [pickupCoords, setPickupCoords] = useState<LatLng | null>(null);
  const loadJob = async () => {
    try {
      const response = await jobAPI.getOne(id as string);
      setJob(response.data);
      // Set reported_late_at from job data if available
      if (response.data.reported_late_at) {
        setReportedLateAt(response.data.reported_late_at);
      }
      // Fetch wallet balance to check if user can pay with credits
      try {
        const walletRes = await userAPI.getWallet();
        setWalletBalance(walletRes.data.credits || 0);
      } catch (e) {
        console.log('Could not fetch wallet:', e);
      }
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

  // Real-time job chat subscription. When the driver sends a new message
  // we refresh the job doc so the new message appears in the chat panel
  // without waiting for a manual reload. Safe to run for any job status —
  // WS handshake will fail cleanly if chat isn't open yet.
  useEffect(() => {
    if (!id) return;
    const unsubscribe = subscribeToRoom(`job:${id}`, (msg) => {
      if (msg?.type === 'message') {
        loadJob();
      }
    });
    return unsubscribe;
  }, [id]);

  // ── Geocode pickup / dropoff addresses once job is loaded ──────────────
  useEffect(() => {
    if (!job) return;
    let cancelled = false;
    (async () => {
      try {
        const [pickup, dropoff] = await Promise.all([
          locationAPI.geocode(job.pickup_location).catch(() => null),
          locationAPI.geocode(job.dropoff_location).catch(() => null),
        ]);
        if (!cancelled) {
          if (pickup?.data) setPickupCoords({ lat: pickup.data.lat, lng: pickup.data.lng });
          if (dropoff?.data) setDropoffCoords({ lat: dropoff.data.lat, lng: dropoff.data.lng });
        }
      } catch { /* non-fatal */ }
    })();
    return () => { cancelled = true; };
  }, [job?.pickup_location, job?.dropoff_location]);

  // ── Subscribe to live driver location when job is started ─────────────
  useEffect(() => {
    const isActive = job?.job_started && job?.status !== 'completed';
    if (!id || !isActive) return;

    // Seed from last-known DB position first (instant rendering).
    locationAPI.getDriverLocation(id as string).then((res) => {
      const loc = res?.data;
      if (loc?.lat != null) setDriverLiveLocation({ lat: loc.lat, lng: loc.lng });
    }).catch(() => {});

    // Then subscribe to live updates via WebSocket.
    const unsub = subscribeToRoom(`location:${id}`, (msg) => {
      if (msg?.type === 'location_update' && msg.lat != null) {
        setDriverLiveLocation({ lat: msg.lat, lng: msg.lng });
      }
    });
    return unsub;
  }, [id, job?.job_started, job?.status]);

  // Auto-open the "Driver completed drop-off, please confirm" modal once the
  // driver has uploaded their drop-off photos. We persist a per-job
  // dismissal flag in AsyncStorage so we don't re-prompt every time the
  // user refreshes or revisits the screen.
  useEffect(() => {
    if (!job || dropoffPromptHandled) return;
    if (job.status !== 'paid') return;
    const driverDoneDropoff = Boolean(
      job.driver_dropoff_checkbox || job.gps_arrived_at
    );
    if (!driverDoneDropoff) return;
    let cancelled = false;
    (async () => {
      try {
        const key = `dropoff_prompt_dismissed_${job._id || id}`;
        const dismissed = await AsyncStorage.getItem(key);
        if (!cancelled && !dismissed) {
          setShowDropoffPrompt(true);
        }
      } catch {
        // If AsyncStorage fails, prefer to show the prompt — confirming the
        // job is more important than avoiding a duplicate prompt.
        if (!cancelled) setShowDropoffPrompt(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [job, dropoffPromptHandled, id]);

  const dismissDropoffPrompt = async () => {
    setShowDropoffPrompt(false);
    setDropoffPromptHandled(true);
    try {
      const key = `dropoff_prompt_dismissed_${job?._id || id}`;
      await AsyncStorage.setItem(key, '1');
    } catch {
      // Best-effort persistence — non-fatal.
    }
  };

  const confirmCompleteFromModal = async () => {
    setMarkingComplete(true);
    try {
      await jobAPI.complete(id as string);
      setShowDropoffPrompt(false);
      setDropoffPromptHandled(true);
      // Surface the rating sheet just like the regular flow.
      setShowRating(true);
      await loadJob();
    } catch (error: any) {
      Alert.alert(
        'Error',
        error.response?.data?.detail || 'Failed to mark complete'
      );
    } finally {
      setMarkingComplete(false);
    }
  };

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadJob();
  }, [id]);

  const handleAcceptQuote = async (quoteId: string) => {
    Alert.alert(
      'Accept Quote',
      'Are you sure you want to accept this quote? You will need to make payment.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Accept',
          onPress: async () => {
            try {
              await quoteAPI.accept(quoteId);
              loadJob();
              Alert.alert('Success', 'Quote accepted! Please proceed to payment.');
            } catch (error: any) {
              Alert.alert('Error', error.response?.data?.detail || 'Failed to accept quote');
            }
          },
        },
      ]
    );
  };

  const handlePayment = async () => {
    setPaymentProcessing(true);
    try {
      const response = await paymentAPI.initialize(id as string);
      if (response.data.authorization_url) {
        const reference = response.data.reference;
        
        // Open Paystack in an in-app browser and wait for it to close
        const result = await WebBrowser.openBrowserAsync(
          response.data.authorization_url,
          {
            dismissButtonStyle: 'close',
            showTitle: true,
            toolbarColor: '#16A34A',
          }
        );
        
        // Browser closed - user either completed payment or cancelled
        // Now verify the payment with the backend
        try {
          const verifyResponse = await paymentAPI.verify(reference);
          if (verifyResponse.data.status === 'success') {
            setPaymentSuccess(true);
            setPaymentProcessing(false);
            // Reload job to reflect paid status
            await loadJob();
            // Show success for 3 seconds then auto-dismiss
            setTimeout(() => {
              setPaymentSuccess(false);
            }, 5000);
            return;
          }
        } catch (verifyErr) {
          console.log('First verify attempt failed, retrying...', verifyErr);
        }
        
        // Retry verification after a short delay (payment might still be processing)
        await new Promise(resolve => setTimeout(resolve, 3000));
        try {
          const retryResponse = await paymentAPI.verify(reference);
          if (retryResponse.data.status === 'success') {
            setPaymentSuccess(true);
            setPaymentProcessing(false);
            await loadJob();
            setTimeout(() => {
              setPaymentSuccess(false);
            }, 5000);
            return;
          }
        } catch (retryErr) {
          console.log('Second verify attempt failed', retryErr);
        }
        
        // If still not verified, show a "Verify Payment" option
        setPaymentProcessing(false);
        Alert.alert(
          'Payment Verification',
          'We couldn\'t confirm your payment immediately. If you completed the payment on Paystack, please tap "Verify Again" or refresh the page.',
          [
            { text: 'Verify Again', onPress: () => retryVerification(reference) },
            { text: 'OK', style: 'cancel' },
          ]
        );
      }
    } catch (error: any) {
      setPaymentProcessing(false);
      Alert.alert('Error', error.response?.data?.detail || 'Failed to initialize payment');
    }
  };

  const handleWalletPayment = async () => {
    const quoteAmount = acceptedQuote?.amount || 0;
    const currencySymbol = job?.currency_symbol || '$';
    
    Alert.alert(
      'Pay with Wallet',
      `Use ${currencySymbol}${quoteAmount.toFixed(2)} from your wallet credit to pay for this job?\n\nWallet Balance: ${currencySymbol}${walletBalance.toFixed(2)}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Pay Now',
          onPress: async () => {
            setWalletPaymentLoading(true);
            try {
              const response = await paymentAPI.payWithWallet(id as string);
              if (response.data.status === 'success') {
                setPaymentSuccess(true);
                setWalletBalance(response.data.remaining_credits || 0);
                await loadJob();
                setTimeout(() => setPaymentSuccess(false), 5000);
                Alert.alert('Success', response.data.message);
              }
            } catch (error: any) {
              Alert.alert('Error', error.response?.data?.detail || 'Failed to pay with wallet');
            } finally {
              setWalletPaymentLoading(false);
            }
          },
        },
      ]
    );
  };

  const retryVerification = async (reference: string) => {
    setPaymentProcessing(true);
    try {
      const response = await paymentAPI.verify(reference);
      if (response.data.status === 'success') {
        setPaymentSuccess(true);
        await loadJob();
        setTimeout(() => setPaymentSuccess(false), 5000);
      } else {
        Alert.alert('Payment Not Found', 'Payment has not been confirmed yet. Please try again later or contact support.');
      }
    } catch (error) {
      Alert.alert('Error', 'Could not verify payment. Please contact support if you were charged.');
    } finally {
      setPaymentProcessing(false);
    }
  };

  const handleMarkComplete = async () => {
    Alert.alert(
      'Mark Complete',
      'Are you sure the job is completed? This will release payment to the driver.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Complete',
          onPress: async () => {
            try {
              await jobAPI.complete(id as string);
              setShowRating(true);
              loadJob();
            } catch (error: any) {
              Alert.alert('Error', error.response?.data?.detail || 'Failed to mark complete');
            }
          },
        },
      ]
    );
  };

  const handleReportLate = async () => {
    try {
      const response = await jobAPI.reportLate(id as string);
      setReportedLateAt(response.data.reported_late_at || new Date().toISOString());
      setShowLateModal(true);
    } catch (error: any) {
      Alert.alert('Error', error.response?.data?.detail || 'Failed to report late driver');
    }
  };

  const handleContactDriver = () => {
    setShowLateModal(false);
    // Driver details are already on the job-details page — just scroll there or do nothing (user is already on this page)
  };

  const handleLateRefund = async () => {
    setLateActionLoading(true);
    try {
      const response = await jobAPI.lateActionRefund(id as string);
      setShowLateModal(false);
      setRefundInfo({
        amount: response.data.amount,
        currency_symbol: response.data.currency_symbol,
      });
      setShowRefundConfirm(true);
    } catch (error: any) {
      Alert.alert('Error', error.response?.data?.detail || 'Failed to process refund');
    } finally {
      setLateActionLoading(false);
    }
  };

  const handleContinueQuotes = async () => {
    setLateActionLoading(true);
    try {
      const response = await jobAPI.lateActionReopen(id as string);
      setShowLateModal(false);
      Alert.alert(
        'Job Reopened',
        response.data.message,
        [{ text: 'OK', onPress: () => loadJob() }]
      );
    } catch (error: any) {
      Alert.alert('Error', error.response?.data?.detail || 'Failed to reopen job');
    } finally {
      setLateActionLoading(false);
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

  const handleSubmitRating = async () => {
    try {
      await jobAPI.rate(id as string, { rating, comment: ratingComment });
      setShowRating(false);
      Alert.alert('Thank You!', 'Your rating has been submitted.');
      loadJob();
    } catch (error: any) {
      Alert.alert('Error', error.response?.data?.detail || 'Failed to submit rating');
    }
  };

  const handleDeleteJob = async () => {
    Alert.alert(
      'Delete Job',
      'Are you sure you want to delete this job?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await jobAPI.delete(id as string);
              router.back();
            } catch (error: any) {
              Alert.alert('Error', error.response?.data?.detail || 'Failed to delete job');
            }
          },
        },
      ]
    );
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

  const itemType = ITEM_TYPES.find(i => i.id === job.item_type);
  const statusColor = JOB_STATUS_COLORS[job.status] || COLORS.gray;
  const statusLabel = JOB_STATUS_LABELS[job.status] || job.status;
  const acceptedQuote = job.quotes?.find((q: any) => q.status === 'accepted' || q.status === 'paid' || q.status === 'completed');

  return (
    <View style={styles.container}>
      <Header title="Job Details" showBack />
      
      {/* Payment Processing Overlay */}
      {paymentProcessing && (
        <View style={styles.paymentOverlay}>
          <View style={styles.paymentOverlayContent}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={styles.paymentOverlayTitle}>Processing Payment...</Text>
            <Text style={styles.paymentOverlaySubtext}>{"Please complete payment in the browser. We'll verify once you return."}</Text>
          </View>
        </View>
      )}

      {/* Payment Success Overlay */}
      {paymentSuccess && (
        <View style={styles.paymentOverlay}>
          <View style={styles.paymentOverlayContent}>
            <View style={styles.successIconCircle}>
              <Feather name="check" size={48} color={COLORS.white} />
            </View>
            <Text style={styles.paymentSuccessTitle}>Payment Successful!</Text>
            <Text style={styles.paymentSuccessSubtext}>
              Your payment has been confirmed. You can now chat with your driver.
            </Text>
            <TouchableOpacity 
              style={styles.successDismissBtn}
              onPress={() => setPaymentSuccess(false)}
            >
              <Text style={styles.successDismissBtnText}>Continue</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
      
      <KeyboardAwareScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 100 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
        keyboardShouldPersistTaps="handled"
        enableOnAndroid
        extraScrollHeight={20}
      >
        {/* Status Badge */}
        <View style={[styles.statusBadge, { backgroundColor: statusColor }]}>
          <Text style={styles.statusText}>{statusLabel}</Text>
        </View>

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
            {/* Per-person pickups for Staff Transport */}
            {job.item_type === 'staff_transport' && Array.isArray(job.pickup_locations) && job.pickup_locations.length > 0 ? (
              <>
                {job.pickup_locations.map((loc: string, idx: number) => (
                  <View key={idx}>
                    <View style={styles.locationRow}>
                      <Feather name="map-pin" size={18} color={COLORS.primary} />
                      <View style={styles.locationInfo}>
                        <Text style={styles.locationLabel}>{'Person ' + (idx + 1) + ' Pickup'}</Text>
                        <Text style={styles.locationText}>{loc}</Text>
                      </View>
                    </View>
                    {idx < job.pickup_locations.length - 1 ? <View style={styles.locationLine} /> : null}
                  </View>
                ))}
                <View style={styles.locationLine} />
              </>
            ) : (
              <>
                <View style={styles.locationRow}>
                  <Feather name="map-pin" size={18} color={COLORS.primary} />
                  <View style={styles.locationInfo}>
                    <Text style={styles.locationLabel}>Pickup</Text>
                    <Text style={styles.locationText}>{job.pickup_location}</Text>
                  </View>
                </View>
                <View style={styles.locationLine} />
              </>
            )}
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
              <Text style={styles.detailLabel}>Date</Text>
              <View style={styles.detailValueRow}>
                <Feather name="calendar" size={16} color={COLORS.gray} />
                <Text style={styles.detailText}>{job.pickup_date}</Text>
              </View>
            </View>
            <View style={styles.detailItem}>
              <Text style={styles.detailLabel}>Time</Text>
              <View style={styles.detailValueRow}>
                <Feather name="clock" size={16} color={COLORS.gray} />
                <Text style={styles.detailText}>{job.pickup_time}</Text>
              </View>
            </View>
            <View style={styles.detailItem}>
              <Text style={styles.detailLabel}>Vehicle</Text>
              <View style={styles.detailValueRow}>
                <Feather name="truck" size={16} color={COLORS.gray} />
                <Text style={styles.detailText}>{job.vehicle_type}</Text>
              </View>
            </View>
            {job.is_fragile && (
              <View style={styles.detailItem}>
                <Text style={styles.detailLabel}>Handling</Text>
                <View style={[styles.detailValueRow, styles.fragileItem]}>
                  <Feather name="alert-triangle" size={16} color={COLORS.warning} />
                  <Text style={[styles.detailText, { color: COLORS.warning }]}>Fragile</Text>
                </View>
              </View>
            )}
          </View>

          {job.additional_info && (
            <View style={styles.additionalInfo}>
              <Text style={styles.additionalLabel}>Additional Info:</Text>
              <Text style={styles.additionalText}>{job.additional_info}</Text>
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
                  <Image source={{ uri: photo }} style={styles.photo} contentFit="cover" cachePolicy="memory-disk" />
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Quotes Section */}
        {job.quotes?.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              Quotes ({job.quotes.length})
            </Text>
            {job.quotes.map((quote: any) => (
              <QuoteCard
                key={quote.id}
                quote={quote}
                currencySymbol={job.currency_symbol || '$'}
                isAccepted={quote.status === 'accepted' || quote.status === 'paid' || quote.status === 'completed'}
                showAcceptButton={job.status === 'has_quote' && quote.status === 'pending'}
                onAccept={() => handleAcceptQuote(quote.id)}
                onViewVehiclePhoto={(uri) => setViewerImage(uri)}
              />
            ))}
          </View>
        )}

        {/* Driver Details (after payment) */}
        {job.payment_status === 'paid' && (job.assigned_driver || acceptedQuote?.driver) && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Your Assigned Driver</Text>
            {(() => {
              const driver = job.assigned_driver || acceptedQuote?.driver;
              if (!driver) return null;
              return (
                <View>
                  {/* Driver Profile Row */}
                  <View style={styles.driverProfileRow}>
                    {driver.profile_photo ? (
                      <TouchableOpacity onPress={() => setViewerImage(driver.profile_photo)} activeOpacity={0.8}>
                        <Image source={{ uri: driver.profile_photo }} style={styles.driverProfilePhoto} contentFit="cover" cachePolicy="memory-disk" />
                      </TouchableOpacity>
                    ) : (
                      <View style={styles.driverPhotoPlaceholderLg}>
                        <Feather name="user" size={36} color={COLORS.white} />
                      </View>
                    )}
                    <View style={styles.driverProfileInfo}>
                      <Text style={styles.driverProfileName}>
                        {driver.full_name} {driver.surname}
                      </Text>
                      {driver.rating > 0 && (
                        <View style={styles.ratingRow}>
                          <Feather name="star" size={14} color="#F59E0B" />
                          <Text style={styles.ratingText}>{driver.rating.toFixed(1)}</Text>
                        </View>
                      )}
                      <Text style={styles.vehicleTypeText}>
                        {(driver.vehicle_type || '').replace('_', ' ').toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  {/* Contact Number */}
                  {driver.phone && (
                    <TouchableOpacity
                      style={styles.driverDetailRow}
                      onPress={() => Linking.openURL(`tel:${driver.phone}`)}
                    >
                      <View style={styles.driverDetailIcon}>
                        <Feather name="phone" size={18} color={COLORS.primary} />
                      </View>
                      <View>
                        <Text style={styles.driverDetailLabel}>Contact Number</Text>
                        <Text style={styles.driverDetailValue}>{driver.phone}</Text>
                      </View>
                      <Feather name="chevron-right" size={18} color={COLORS.gray} style={{ marginLeft: 'auto' }} />
                    </TouchableOpacity>
                  )}

                  {/* Call Driver Button */}
                  {driver.phone && (
                    <TouchableOpacity
                      style={styles.callButton}
                      onPress={() => Linking.openURL(`tel:${driver.phone}`)}
                      activeOpacity={0.7}
                    >
                      <Feather name="phone-call" size={20} color={COLORS.white} />
                      <Text style={styles.callButtonText}>Call Driver</Text>
                    </TouchableOpacity>
                  )}

                  {/* License Plate */}
                  {driver.license_plate && (
                    <View style={styles.driverDetailRow}>
                      <View style={styles.driverDetailIcon}>
                        <Feather name="hash" size={18} color={COLORS.primary} />
                      </View>
                      <View>
                        <Text style={styles.driverDetailLabel}>License Plate</Text>
                        <Text style={styles.driverDetailValue}>{driver.license_plate}</Text>
                      </View>
                    </View>
                  )}

                  {/* Vehicle Photo */}
                  {driver.vehicle_photo && (
                    <View style={styles.vehiclePhotoSection}>
                      <Text style={styles.vehiclePhotoLabel}>Vehicle Photo</Text>
                      <TouchableOpacity onPress={() => setViewerImage(driver.vehicle_photo)} activeOpacity={0.8}>
                        <Image source={{ uri: driver.vehicle_photo }} style={styles.vehiclePhoto} contentFit="cover" cachePolicy="memory-disk" />
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            })()}
          </View>
        )}

        {/* Chat Section (after payment) */}
        {job.payment_status === 'paid' && job.status !== 'completed' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Chat</Text>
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

        {/* Payment Success Message */}
        {job.payment_status === 'paid' && job.status !== 'completed' && (
          <View style={styles.paymentMessage}>
            <Feather name="check-circle" size={20} color={COLORS.primary} />
            <Text style={styles.paymentMessageText}>
              Payment is successful and is kept in the app until the job is marked as completed
            </Text>
          </View>
        )}

        {/* Report a Problem (after payment-success banner) */}
        {(job.payment_status === 'paid' || job.status === 'paid') && (
          <View style={styles.reportProblemSection}>
            {!job.has_open_dispute ? (
              <TouchableOpacity
                style={styles.reportProblemBtn}
                onPress={() => setShowReportProblem(true)}
                activeOpacity={0.7}
              >
                <Feather name="alert-triangle" size={18} color={COLORS.warning} />
                <Text style={styles.reportProblemText}>Report a Problem</Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.disputeBanner}>
                <Feather name="alert-circle" size={16} color={COLORS.warning} />
                <Text style={styles.disputeBannerText}>Dispute under review by admin</Text>
              </View>
            )}
          </View>
        )}

        {/* Rating Modal */}
        {showRating && (
          <View style={styles.ratingCard}>
            <Text style={styles.ratingTitle}>Rate your driver</Text>
            <View style={styles.starsContainer}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity key={star} onPress={() => setRating(star)}>
                  <Feather
                    name="star"
                    size={32}
                    color={star <= rating ? COLORS.warning : COLORS.lightGray}
                  />
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              style={styles.ratingInput}
              placeholder="Leave a comment (optional)"
              value={ratingComment}
              onChangeText={setRatingComment}
              multiline
            />
            <Button title="Submit Rating" onPress={handleSubmitRating} />
          </View>
        )}
      </KeyboardAwareScrollView>

      {/* Footer Actions */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        {job.status === 'pending' && (
          <View style={styles.footerButtons}>
            <Button
              title="Edit"
              variant="outline"
              onPress={() => router.push(`/(user)/create-job?edit=${job.id}`)}
              style={styles.footerButton}
            />
            <Button
              title="Delete"
              variant="danger"
              onPress={handleDeleteJob}
              style={styles.footerButton}
            />
          </View>
        )}
        {job.status === 'driver_assigned' && (
          <View>
            {/* Price summary — user sees their local currency price and the
                actual ZAR amount that will be charged via Paystack. */}
            {acceptedQuote?.amount > 0 && localPrice !== undefined && zarPrice !== undefined && (
              <View style={styles.priceCard}>
                <Text style={styles.priceTitle}>Price Summary</Text>
                <View style={styles.priceRow}>
                  <Text style={styles.priceLabel}>Your price ({userCurrency})</Text>
                  <Text style={styles.priceValue}>
                    {userCurrencySymbol}{localPrice.toFixed(2)}
                  </Text>
                </View>
                {userCurrency !== 'ZAR' && (
                  <View style={styles.priceRow}>
                    <Text style={styles.priceLabelMuted}>Charged in ZAR (Paystack)</Text>
                    <Text style={styles.priceValueMuted}>R{zarPrice.toFixed(2)}</Text>
                  </View>
                )}
                {acceptedQuote.driver_currency && acceptedQuote.driver_currency !== userCurrency && (
                  <Text style={styles.priceFootnote}>
                    Driver quoted {acceptedQuote.driver_currency_symbol || ''}{acceptedQuote.amount.toFixed(2)} {acceptedQuote.driver_currency} · live rate applied
                  </Text>
                )}
              </View>
            )}
            {walletBalance >= (acceptedQuote?.amount || 0) && (acceptedQuote?.amount || 0) > 0 && (
              <TouchableOpacity
                style={styles.walletPayButton}
                onPress={handleWalletPayment}
                disabled={walletPaymentLoading || paymentProcessing}
                activeOpacity={0.7}
              >
                <View style={styles.walletPayContent}>
                  <View style={styles.walletPayLeft}>
                    <Feather name="credit-card" size={20} color={COLORS.white} />
                    <View>
                      <Text style={styles.walletPayTitle}>Pay with Wallet Credit</Text>
                      <Text style={styles.walletPayBalance}>
                        Balance: {job.currency_symbol}{walletBalance.toFixed(2)}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.walletPayAmount}>
                    {job.currency_symbol}{acceptedQuote?.amount?.toFixed(2)}
                  </Text>
                </View>
              </TouchableOpacity>
            )}
            <Button
              title={
                localPrice !== undefined
                  ? `Pay with Paystack — ${userCurrencySymbol}${localPrice.toFixed(2)}`
                  : `Pay with Paystack ${job.currency_symbol}${acceptedQuote?.amount?.toFixed(2)}`
              }
              onPress={handlePayment}
              loading={paymentProcessing}
              icon={<Feather name="external-link" size={20} color={COLORS.white} />}
            />
          </View>
        )}
        {job.status === 'paid' && (
          <View>
            <View style={styles.actionRow}>
              <Button
                title="Mark Complete"
                onPress={handleMarkComplete}
                style={styles.fullWidthBtn}
                icon={<Feather name="check" size={20} color={COLORS.white} />}
              />
            </View>
            {!job.job_started && (
              <View style={styles.actionRow}>
                <Button
                  title="Report Late"
                  variant="danger"
                  onPress={handleReportLate}
                  style={styles.fullWidthBtn}
                />
              </View>
            )}
            {job.job_started && (
              <View style={styles.actionRow}>
                <View style={styles.jobStartedBanner}>
                  <Feather name="play-circle" size={16} color={COLORS.info} />
                  <Text style={styles.jobStartedBannerText}>Driver has started the job</Text>
                </View>
              </View>
            )}
          </View>
        )}
      </View>

      {/* ── Live Tracking Map (user view) ─────────────────────────────────
          Shown while the job is paid & the driver has pressed Start Job.
          Receives the driver's GPS coordinates via WebSocket and renders
          a real-time moving marker on the map.                          */}
      {job.payment_status === 'paid' && job.job_started && job.status !== 'completed' && (
        <View style={styles.card}>
          <View style={styles.sectionHeader}>
            <Feather name="navigation" size={16} color={COLORS.primary} />
            <Text style={styles.sectionTitle}>Live Driver Tracking</Text>
            {driverLiveLocation && (
              <View style={styles.liveIndicatorDot} />
            )}
          </View>
          <LiveTrackingMap
            driverLocation={driverLiveLocation}
            destinationCoords={dropoffCoords}
            originCoords={pickupCoords}
            showOrigin
            height={240}
          />
          {!driverLiveLocation && (
            <View style={styles.locationWaitBanner}>
              <Feather name="clock" size={14} color={COLORS.gray} />
              <Text style={styles.locationWaitText}>{'Waiting for driver\'s location…'}</Text>
            </View>
          )}
        </View>
      )}

      {/* Driver Drop-Off Confirmation Modal — auto-shown once the driver
          uploads their drop-off proof photos. Lets the user confirm
          completion and release payment, or dismiss and use the inline
          "Mark Complete" button later. */}
      <Modal
        visible={showDropoffPrompt}
        transparent
        animationType="fade"
        onRequestClose={() => !markingComplete && dismissDropoffPrompt()}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.dropoffModal}>
            <View style={styles.dropoffIconWrap}>
              <Feather name="check-circle" size={44} color={COLORS.primary} />
            </View>
            <Text style={styles.dropoffTitle}>Driver completed drop-off</Text>
            <Text style={styles.dropoffSubtitle}>
              Your driver has uploaded the drop-off proof photos. If everything
              looks good, mark the job as complete to release payment to the
              driver.
            </Text>

            {Array.isArray(job?.dropoff_photos) && job.dropoff_photos.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.dropoffPhotosScroll}
                contentContainerStyle={{ gap: 8 }}
              >
                {job.dropoff_photos.map((uri: string, idx: number) => (
                  <TouchableOpacity
                    key={idx}
                    activeOpacity={0.8}
                    onPress={() => setViewerImage(uri)}
                    style={styles.dropoffPhotoThumb}
                  >
                    <Image source={{ uri }} style={styles.dropoffPhotoImg} contentFit="cover" cachePolicy="memory-disk" />
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            <TouchableOpacity
              style={[
                styles.dropoffPrimaryBtn,
                markingComplete && { opacity: 0.7 },
              ]}
              onPress={confirmCompleteFromModal}
              disabled={markingComplete}
              activeOpacity={0.85}
            >
              {markingComplete ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <>
                  <Feather name="check" size={18} color={COLORS.white} />
                  <Text style={styles.dropoffPrimaryBtnText}>
                    Yes, mark as complete
                  </Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.dropoffSecondaryBtn}
              onPress={dismissDropoffPrompt}
              disabled={markingComplete}
              activeOpacity={0.7}
            >
              <Text style={styles.dropoffSecondaryBtnText}>
                Not yet — I&apos;ll review first
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Late Driver Options Modal */}
      <Modal
        visible={showLateModal}
        transparent
        animationType="slide"
        onRequestClose={() => !lateActionLoading && setShowLateModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.lateModal}>
            <View style={styles.lateModalHeader}>
              <Feather name="alert-circle" size={32} color={COLORS.danger} />
              <Text style={styles.lateModalTitle}>Driver Reported Late</Text>
              <Text style={styles.lateModalSubtitle}>What would you like to do?</Text>
            </View>

            <TouchableOpacity
              style={styles.lateOptionBtn}
              onPress={handleContactDriver}
              disabled={lateActionLoading}
            >
              <View style={[styles.lateOptionIcon, { backgroundColor: COLORS.info + '20' }]}>
                <Feather name="phone" size={22} color={COLORS.info} />
              </View>
              <View style={styles.lateOptionTextWrap}>
                <Text style={styles.lateOptionTitle}>Contact Driver</Text>
                <Text style={styles.lateOptionDesc}>{"View driver's contact details"}</Text>
              </View>
              <Feather name="chevron-right" size={20} color={COLORS.gray} />
            </TouchableOpacity>

            {/* 30-minute delay notice */}
            <View style={styles.delayNotice}>
              <Feather name="clock" size={16} color={COLORS.warning} />
              <Text style={styles.delayNoticeText}>
                Refund and accepting other quotes options will be available 30 minutes after reporting.
              </Text>
            </View>

            <TouchableOpacity
              style={[styles.lateOptionBtn, { opacity: 0.5 }]}
              onPress={handleLateRefund}
              disabled={true}
            >
              <View style={[styles.lateOptionIcon, { backgroundColor: COLORS.danger + '20' }]}>
                <Feather name="dollar-sign" size={22} color={COLORS.danger} />
              </View>
              <View style={styles.lateOptionTextWrap}>
                <Text style={styles.lateOptionTitle}>Request Refund</Text>
                <Text style={styles.lateOptionDesc}>Available after 30 minutes</Text>
              </View>
              <Feather name="lock" size={18} color={COLORS.gray} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.lateOptionBtn, { opacity: 0.5 }]}
              onPress={handleContinueQuotes}
              disabled={true}
            >
              <View style={[styles.lateOptionIcon, { backgroundColor: COLORS.primary + '20' }]}>
                <Feather name="refresh-cw" size={22} color={COLORS.primary} />
              </View>
              <View style={styles.lateOptionTextWrap}>
                <Text style={styles.lateOptionTitle}>Continue Getting Quotes</Text>
                <Text style={styles.lateOptionDesc}>Available after 30 minutes</Text>
              </View>
              <Feather name="lock" size={18} color={COLORS.gray} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.lateModalCancel}
              onPress={() => setShowLateModal(false)}
              disabled={lateActionLoading}
            >
              <Text style={styles.lateModalCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Refund Confirmation Modal */}
      <Modal
        visible={showRefundConfirm}
        transparent
        animationType="fade"
        onRequestClose={() => setShowRefundConfirm(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.refundModal}>
            <View style={styles.refundIconWrap}>
              <Feather name="check-circle" size={48} color={COLORS.primary} />
            </View>
            <Text style={styles.refundTitle}>Refund Credited</Text>
            <Text style={styles.refundAmount}>
              {refundInfo.currency_symbol}{refundInfo.amount.toFixed(2)}
            </Text>
            <Text style={styles.refundDesc}>
              has been credited to your wallet. You can request a cash refund from the Wallet page.
            </Text>
            <TouchableOpacity
              style={styles.refundWalletBtn}
              onPress={() => {
                setShowRefundConfirm(false);
                router.replace('/(user)/wallet');
              }}
            >
              <Feather name="credit-card" size={18} color={COLORS.white} />
              <Text style={styles.refundWalletBtnText}>Go to Wallet</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.refundCloseBtn}
              onPress={() => {
                setShowRefundConfirm(false);
                router.replace('/(user)/dashboard');
              }}
            >
              <Text style={styles.refundCloseBtnText}>Back to Dashboard</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Full Screen Image Viewer */}
      <ImageViewer
        visible={!!viewerImage}
        imageUri={viewerImage || ''}
        onClose={() => setViewerImage(null)}
      />

      {/* Report a Problem Modal */}
      <ReportProblemModal
        visible={showReportProblem}
        onClose={() => setShowReportProblem(false)}
        jobId={id as string}
        onSuccess={loadJob}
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
  statusBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 16,
    marginBottom: 16,
  },
  statusText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '600',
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
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 4,
    minWidth: 80,
  },
  detailLabel: {
    fontSize: 11,
    color: COLORS.gray,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  detailValueRow: {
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
  driverInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  driverPhoto: {
    width: 64,
    height: 64,
    borderRadius: 32,
  },
  driverPhotoPlaceholder: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.lightGray,
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverDetails: {
    marginLeft: 16,
    flex: 1,
  },
  driverName: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 4,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  contactText: {
    fontSize: 14,
    color: COLORS.darkGray,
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
  paymentMessage: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    backgroundColor: COLORS.primaryLight + '20',
    borderRadius: SIZES.radius,
  },
  paymentMessageText: {
    flex: 1,
    fontSize: 13,
    color: COLORS.primary,
  },
  ratingCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 20,
    alignItems: 'center',
  },
  ratingTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 16,
  },
  starsContainer: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  ratingInput: {
    width: '100%',
    height: 80,
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius,
    padding: 12,
    marginBottom: 16,
    textAlignVertical: 'top',
  },
  footer: {
    padding: 16,
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
  },
  footerButtons: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 10,
  },
  footerButton: {
    width: '100%',
    alignSelf: 'stretch',
  },
  actionRow: {
    width: '100%',
    marginBottom: 10,
  },
  fullWidthBtn: {
    width: '100%',
    alignSelf: 'stretch',
  },
  jobStartedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
    backgroundColor: COLORS.info + '15',
    borderRadius: SIZES.radius,
    paddingVertical: 12,
    gap: 6,
  },
  jobStartedBannerText: {
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.info,
  },
  liveIndicatorDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#22C55E',
    marginLeft: 4,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.black,
    flex: 1,
  },
  locationWaitBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 4,
    paddingTop: 6,
  },
  locationWaitText: {
    fontSize: 12,
    color: COLORS.gray,
  },
  reportProblemSection: {
    paddingHorizontal: 16,
    marginTop: 8,
    marginBottom: 8,
  },
  reportProblemBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
    paddingVertical: 12,
    gap: 6,
    marginTop: 4,
    borderWidth: 1,
    borderColor: COLORS.warning + '40',
    borderRadius: SIZES.radius,
  },
  reportProblemText: {
    fontSize: 14,
    color: COLORS.warning,
    fontWeight: '600',
  },
  disputeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
    backgroundColor: COLORS.warning + '12',
    borderRadius: SIZES.radius,
    paddingVertical: 12,
    paddingHorizontal: 12,
    marginTop: 4,
    gap: 6,
  },
  disputeBannerText: {
    fontSize: 12,
    color: COLORS.warning,
    fontWeight: '600',
  },
  walletPayButton: {
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius,
    padding: 16,
    marginBottom: 10,
  },
  currencyCard: {
    backgroundColor: '#0F172A',
    borderRadius: SIZES.radius,
    padding: 14,
    marginBottom: 12,
  },
  priceCard: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.lightGray,
    borderRadius: SIZES.radius,
    padding: 14,
    marginBottom: 12,
  },
  priceTitle: { fontSize: 13, fontWeight: '700', color: COLORS.gray, letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: 10 },
  priceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  priceLabel: { fontSize: 14, color: COLORS.black },
  priceValue: { fontSize: 16, fontWeight: '700', color: COLORS.primary },
  priceLabelMuted: { fontSize: 13, color: COLORS.gray },
  priceValueMuted: { fontSize: 13, color: COLORS.darkGray, fontWeight: '500' },
  priceFootnote: { fontSize: 11, color: COLORS.gray, marginTop: 6, fontStyle: 'italic' },
  walletPayContent: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  walletPayLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  walletPayTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.white,
  },
  walletPayBalance: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.8)',
    marginTop: 2,
  },
  walletPayAmount: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.white,
  },
  paymentOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.6)',
    zIndex: 100,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  paymentOverlayContent: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    padding: 32,
    alignItems: 'center',
    width: '100%',
    maxWidth: 340,
  },
  paymentOverlayTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.black,
    marginTop: 16,
    textAlign: 'center',
  },
  paymentOverlaySubtext: {
    fontSize: 14,
    color: COLORS.gray,
    marginTop: 8,
    textAlign: 'center',
    lineHeight: 20,
  },
  successIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paymentSuccessTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.primary,
    marginTop: 20,
    textAlign: 'center',
  },
  paymentSuccessSubtext: {
    fontSize: 14,
    color: COLORS.gray,
    marginTop: 8,
    textAlign: 'center',
    lineHeight: 20,
  },
  successDismissBtn: {
    marginTop: 24,
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    paddingHorizontal: 48,
    borderRadius: 12,
  },
  successDismissBtnText: {
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '600',
  },
  driverProfileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  driverProfilePhoto: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 3,
    borderColor: COLORS.primary,
  },
  driverPhotoPlaceholderLg: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverProfileInfo: {
    marginLeft: 16,
    flex: 1,
  },
  driverProfileName: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.black,
    marginBottom: 4,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  ratingText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#F59E0B',
  },
  vehicleTypeText: {
    fontSize: 13,
    color: COLORS.gray,
    fontWeight: '500',
  },
  driverDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  callButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius,
    paddingVertical: 14,
    marginTop: 16,
    gap: 10,
  },
  callButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.white,
  },
  driverDetailIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.primaryLight + '30',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  driverDetailLabel: {
    fontSize: 12,
    color: COLORS.gray,
    marginBottom: 2,
  },
  driverDetailValue: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.black,
  },
  vehiclePhotoSection: {
    marginTop: 16,
  },
  vehiclePhotoLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.darkGray,
    marginBottom: 8,
  },
  vehiclePhoto: {
    width: '100%',
    height: 180,
    borderRadius: 12,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  lateModal: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 32,
  },
  lateModalHeader: {
    alignItems: 'center',
    marginBottom: 20,
  },
  lateModalTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: COLORS.black,
    marginTop: 12,
  },
  lateModalSubtitle: {
    fontSize: 14,
    color: COLORS.gray,
    marginTop: 4,
  },
  lateOptionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.background,
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
  },
  lateOptionIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  lateOptionTextWrap: {
    flex: 1,
  },
  lateOptionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
  },
  lateOptionDesc: {
    fontSize: 12,
    color: COLORS.gray,
    marginTop: 2,
  },
  lateModalCancel: {
    alignItems: 'center',
    paddingVertical: 14,
    marginTop: 4,
  },
  lateModalCancelText: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.gray,
  },
  delayNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.warning + '15',
    borderRadius: SIZES.radius,
    padding: 12,
    marginBottom: 12,
    gap: 10,
  },
  delayNoticeText: {
    flex: 1,
    fontSize: 13,
    color: COLORS.darkGray,
    lineHeight: 18,
  },
  refundModal: {
    backgroundColor: COLORS.white,
    marginHorizontal: 24,
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
    alignSelf: 'center',
    marginTop: 'auto',
    marginBottom: 'auto',
  },
  refundIconWrap: {
    marginBottom: 16,
  },
  refundTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.black,
  },
  refundAmount: {
    fontSize: 32,
    fontWeight: '800',
    color: COLORS.primary,
    marginTop: 8,
  },
  refundDesc: {
    fontSize: 14,
    color: COLORS.gray,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },
  refundWalletBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 24,
    marginTop: 20,
    width: '100%',
    gap: 8,
  },
  refundWalletBtnText: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.white,
  },
  refundCloseBtn: {
    paddingVertical: 12,
    marginTop: 8,
  },
  refundCloseBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.gray,
  },

  /* ----- Drop-off completion prompt modal ----- */
  dropoffModal: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
  },
  dropoffIconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.primary + '15',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  dropoffTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.black,
    textAlign: 'center',
    marginBottom: 6,
  },
  dropoffSubtitle: {
    fontSize: 13,
    color: COLORS.gray,
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 14,
  },
  dropoffPhotosScroll: {
    alignSelf: 'stretch',
    marginBottom: 14,
  },
  dropoffPhotoThumb: {
    width: 76,
    height: 76,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: COLORS.lightGray,
  },
  dropoffPhotoImg: { width: '100%', height: '100%' },
  dropoffPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    alignSelf: 'stretch',
    backgroundColor: COLORS.primary,
    paddingVertical: 13,
    borderRadius: 10,
    marginTop: 4,
  },
  dropoffPrimaryBtnText: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '700',
  },
  dropoffSecondaryBtn: {
    alignSelf: 'stretch',
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 6,
  },
  dropoffSecondaryBtnText: {
    color: COLORS.gray,
    fontSize: 14,
    fontWeight: '600',
  },
});
