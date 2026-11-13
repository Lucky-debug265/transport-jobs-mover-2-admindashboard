import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  TextInput,
  Linking,
  RefreshControl,
  Modal,
  ScrollView,
} from 'react-native';
import { Image } from 'expo-image';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES, ITEM_TYPES, VEHICLE_TYPES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { Button } from '../../src/components/Button';
import { Input } from '../../src/components/Input';
import { jobAPI, quoteAPI, chatAPI, locationAPI } from '../../src/services/api';
import { subscribeToRoom, sendToRoom } from '../../src/services/socket';
import { enqueueAction, registerExecutor, initAutoFlush, subscribeQueue, QueuedAction } from '../../src/services/uploadQueue';
import { useAuthStore } from '../../src/store/authStore';
import { ImageViewer } from '../../src/components/ImageViewer';
import { ReportProblemModal } from '../../src/components/ReportProblemModal';
import { LiveTrackingMap, LatLng, haversineKm } from '../../src/components/LiveTrackingMap';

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
  // Optional labour headcount — number of extra people the driver is
  // bringing to help with the job. Empty string means "not specified".
  const [quoteLabour, setQuoteLabour] = useState('');
  const [submittingQuote, setSubmittingQuote] = useState(false);
  const [chatMessage, setChatMessage] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const [editingQuote, setEditingQuote] = useState(false);
  const [cancellingJob, setCancellingJob] = useState(false);
  const [startingJob, setStartingJob] = useState(false);
  // Offline queue: pending count is shown as a small banner so drivers
  // know their submissions are queued and syncing when the network is
  // flaky. The executor is registered once on mount; auto-flush hooks
  // into NetInfo + AppState.
  const [queuePending, setQueuePending] = useState(0);
  const [showPickupPhotoModal, setShowPickupPhotoModal] = useState(false);
  const [pickupPhotos, setPickupPhotos] = useState<string[]>([]);
  const [arriving, setArriving] = useState(false);
  // Drop-off proof photo modal — driver must upload ≥2 photos before
  // arrival/drop-off can be marked. Photos are surfaced to admin on the
  // In-Progress dashboard.
  const [showDropoffPhotoModal, setShowDropoffPhotoModal] = useState(false);
  const [dropoffPhotos, setDropoffPhotos] = useState<string[]>([]);
  const [showReportProblem, setShowReportProblem] = useState(false);

  // ── Live location tracking (emitted when job is started) ──
  const locationSubRef = useRef<(() => void) | null>(null);
  const locationWatchRef = useRef<Location.LocationSubscription | null>(null);
  const lastEmitRef = useRef<number>(0); // throttle: emit max every 5 s
  const [driverLocation, setDriverLocation] = useState<LatLng | null>(null);
  const [dropoffCoords, setDropoffCoords] = useState<LatLng | null>(null);
  const [pickupCoords, setPickupCoords] = useState<LatLng | null>(null);
  const [locationPermGranted, setLocationPermGranted] = useState(false);

  const captureGPS = async (): Promise<{ lat: number; lng: number } | null> => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') return null;
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      return { lat: pos.coords.latitude, lng: pos.coords.longitude };
    } catch {
      return null;
    }
  };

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

  // Real-time job chat subscription. When the user sends a new message
  // we refresh the job doc so the new message appears in the chat panel
  // without waiting for a manual reload.
  useEffect(() => {
    if (!id) return;
    const unsubscribe = subscribeToRoom(`job:${id}`, (msg) => {
      if (msg?.type === 'message') {
        loadJob();
      }
    });
    return unsubscribe;
  }, [id]);

  // Offline upload queue: register the executor once and subscribe to
  // pending count. On network failure driver submissions are queued and
  // auto-retried when connectivity returns.
  useEffect(() => {
    initAutoFlush();
    registerExecutor(async (action: QueuedAction) => {
      if (action.type === 'driverStart') {
        await jobAPI.driverStart(action.jobId, action.photos, action.lat, action.lng);
      } else if (action.type === 'driverArrived') {
        await jobAPI.driverArrived(action.jobId, action.lat, action.lng, action.photos);
      }
      // Refresh the currently viewed job in case this was for it
      if (action.jobId === id) loadJob();
    });
    const unsub = subscribeQueue(q => setQueuePending(q.length));
    return unsub;
  }, [id]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadJob();
  }, [id]);

  const myQuote = job?.quotes?.find((q: any) => q.driver_id === user?.id);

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

  // ── Start live location tracking when job is in progress ──────────────
  useEffect(() => {
    const isAccepted = job?.quotes?.some(
      (q: any) => q.driver_id === user?.id && (q.status === 'accepted' || q.status === 'paid')
    );
    const shouldTrack = job?.job_started && isAccepted && job?.status !== 'completed';

    if (!shouldTrack) {
      locationWatchRef.current?.remove();
      locationWatchRef.current = null;
      locationSubRef.current?.();
      locationSubRef.current = null;
      return;
    }

    const startTracking = async () => {
      const { status, canAskAgain } = await Location.getForegroundPermissionsAsync();

      if (status !== 'granted') {
        if (canAskAgain) {
          const { status: asked } = await Location.requestForegroundPermissionsAsync();
          if (asked !== 'granted') {
            Alert.alert(
              'Location needed',
              'Your live location helps customers track the job. Please enable it in Settings.',
              [
                { text: 'Open Settings', onPress: () => Linking.openSettings() },
                { text: 'Not now', style: 'cancel' },
              ]
            );
            return;
          }
        } else {
          Alert.alert(
            'Location disabled',
            'Enable location in your device Settings so customers can track the job.',
            [{ text: 'Open Settings', onPress: () => Linking.openSettings() }]
          );
          return;
        }
      }

      setLocationPermGranted(true);

      const locationRoom = `location:${id}`;
      locationSubRef.current = subscribeToRoom(locationRoom, () => {});

      locationWatchRef.current = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, distanceInterval: 10, timeInterval: 5000 },
        (position) => {
          const lat = position.coords.latitude;
          const lng = position.coords.longitude;
          setDriverLocation({ lat, lng });
          const now = Date.now();
          if (now - lastEmitRef.current >= 5000) {
            lastEmitRef.current = now;
            sendToRoom(locationRoom, { type: 'location_update', lat, lng });
          }
        }
      );
    };

    startTracking();

    return () => {
      locationWatchRef.current?.remove();
      locationWatchRef.current = null;
      locationSubRef.current?.();
      locationSubRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.job_started, job?.status, id, user?.id]);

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
    // Open the photo upload modal — driver must upload 1-3 pickup photos before starting
    setPickupPhotos([]);
    setShowPickupPhotoModal(true);
  };

  const pickPickupPhoto = async () => {
    if (pickupPhotos.length >= 3) {
      Alert.alert('Limit Reached', 'Maximum 3 pickup photos');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.5,
      base64: true,
    });
    if (!result.canceled && result.assets[0].base64) {
      setPickupPhotos([...pickupPhotos, `data:image/jpeg;base64,${result.assets[0].base64}`]);
    }
  };

  const removePickupPhoto = (index: number) => {
    setPickupPhotos(pickupPhotos.filter((_, i) => i !== index));
  };

  const submitStartJob = async () => {
    if (pickupPhotos.length < 1) {
      Alert.alert('Photos Required', 'Please upload at least 1 pickup photo');
      return;
    }
    setStartingJob(true);
    try {
      const gps = await captureGPS();
      const res = await jobAPI.driverStart(id as string, pickupPhotos, gps?.lat, gps?.lng);
      setShowPickupPhotoModal(false);
      setPickupPhotos([]);
      const mismatchMsg = res.data?.gps_mismatch
        ? '\n\n⚠️ Note: Your GPS shows you may not be at the pickup address. This has been flagged for admin review.'
        : '';
      Alert.alert('Job Started', 'The customer has been notified that you have started the job.' + mismatchMsg);
      loadJob();
    } catch (error: any) {
      // Distinguish network errors (no response) from server-side rejects.
      // On network failure we queue the payload locally so the driver
      // doesn't lose their photos — it will auto-sync when back online.
      const noNetwork = !error?.response;
      if (noNetwork) {
        try {
          const gps = await captureGPS().catch(() => null);
          await enqueueAction({
            type: 'driverStart',
            jobId: id as string,
            photos: pickupPhotos,
            lat: gps?.lat,
            lng: gps?.lng,
          });
          setShowPickupPhotoModal(false);
          setPickupPhotos([]);
          Alert.alert(
            'Saved Offline',
            'No internet detected. Your pickup photos are saved and will auto-sync when you\'re back online.'
          );
        } catch (e) {
          Alert.alert('Error', 'Failed to save offline. Please try again.');
        }
      } else {
        Alert.alert('Error', error.response?.data?.detail || 'Failed to start job');
      }
    } finally {
      setStartingJob(false);
    }
  };

  const handleArrived = () => {
    // Open the drop-off photo upload modal — driver MUST upload ≥2 photos
    // before arrival can be marked. Photos appear on the admin In-Progress
    // dashboard as audit evidence.
    setDropoffPhotos([]);
    setShowDropoffPhotoModal(true);
  };

  const pickDropoffPhoto = async () => {
    if (dropoffPhotos.length >= 5) {
      Alert.alert('Limit Reached', 'Maximum 5 drop-off photos');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.5,
      base64: true,
    });
    if (!result.canceled && result.assets[0].base64) {
      setDropoffPhotos([...dropoffPhotos, `data:image/jpeg;base64,${result.assets[0].base64}`]);
    }
  };

  const removeDropoffPhoto = (index: number) => {
    setDropoffPhotos(dropoffPhotos.filter((_, i) => i !== index));
  };

  const submitArrived = async () => {
    if (dropoffPhotos.length < 2) {
      Alert.alert('Photos Required', 'Please upload at least 2 drop-off proof photos.');
      return;
    }
    setArriving(true);
    try {
      const gps = await captureGPS();
      await jobAPI.driverArrived(id as string, gps?.lat, gps?.lng, dropoffPhotos);
      setShowDropoffPhotoModal(false);
      setDropoffPhotos([]);
      Alert.alert(
        'Arrival Logged',
        'Drop-off photos uploaded and customer notified. They have 3 hours to confirm completion.'
      );
      loadJob();
    } catch (e: any) {
      const noNetwork = !e?.response;
      if (noNetwork) {
        try {
          const gps = await captureGPS().catch(() => null);
          await enqueueAction({
            type: 'driverArrived',
            jobId: id as string,
            photos: dropoffPhotos,
            lat: gps?.lat,
            lng: gps?.lng,
          });
          setShowDropoffPhotoModal(false);
          setDropoffPhotos([]);
          Alert.alert(
            'Saved Offline',
            'No internet detected. Your drop-off photos are saved and will auto-sync when you\'re back online.'
          );
        } catch {
          Alert.alert('Error', 'Failed to save offline. Please try again.');
        }
      } else {
        Alert.alert('Error', e.response?.data?.detail || 'Failed to mark arrival');
      }
    } finally {
      setArriving(false);
    }
  };

  const handleSubmitQuote = async () => {
    const amount = parseFloat(quoteAmount);
    if (isNaN(amount) || amount <= 0) {
      Alert.alert('Error', 'Please enter a valid amount');
      return;
    }

    const isStaffTransport = job?.item_type === 'staff_transport';
    const commissionRate = isStaffTransport ? 0.20 : 0.08;
    const commissionLabel = isStaffTransport ? '20% Commission' : '8% Commission';
    const commission = amount * commissionRate;
    const earnings = amount - commission;

    Alert.alert(
      'Confirm Quote',
      `Quote Amount: ${job?.currency_symbol}${amount.toFixed(2)}\n${commissionLabel}: ${job?.currency_symbol}${commission.toFixed(2)}\nYour Earnings: ${job?.currency_symbol}${earnings.toFixed(2)}${isStaffTransport ? '\n\nStaff Transport job-20% app commission applies as the quoted amount will recur on your end without the app' : ''}`,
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
                // Optional: only send when the driver typed a valid non-
                // negative integer. Empty / non-numeric → omitted, backend
                // stores null and the customer won't see the labour row.
                ...(quoteLabour.trim() !== '' &&
                  Number.isInteger(Number(quoteLabour)) &&
                  Number(quoteLabour) >= 0
                  ? { labour: parseInt(quoteLabour, 10) }
                  : {}),
              });
              Alert.alert('Success', 'Quote submitted successfully!');
              setQuoteAmount('');
              setQuoteMessage('');
              setQuoteLabour('');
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
        // Same optional labour handling as the create path — empty leaves
        // the existing value untouched (backend treats absent/None as
        // "no change").
        ...(quoteLabour.trim() !== '' &&
          Number.isInteger(Number(quoteLabour)) &&
          Number(quoteLabour) >= 0
          ? { labour: parseInt(quoteLabour, 10) }
          : {}),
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
      {queuePending > 0 && (
        <View style={styles.syncBanner}>
          <Feather name="cloud" size={14} color={COLORS.white} />
          <Text style={styles.syncBannerText}>
            {queuePending} pending upload{queuePending === 1 ? '' : 's'} — will auto-sync when online
          </Text>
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
                <Text style={styles.detailText}>
                  {VEHICLE_TYPES.find((v) => v.id === job.vehicle_type)?.label || job.vehicle_type}
                </Text>
              </View>
            </View>
            {!!job.is_fragile && (
              <View style={styles.detailItem}>
                <Text style={styles.detailLabel}>Handling</Text>
                <View style={[styles.detailValueRow, styles.fragileItem]}>
                  <Feather name="alert-triangle" size={16} color={COLORS.warning} />
                  <Text style={[styles.detailText, { color: COLORS.warning }]}>Fragile</Text>
                </View>
              </View>
            )}
          </View>

          {!!job.additional_info && (
            <View style={styles.additionalInfo}>
              <Text style={styles.additionalLabel}>Additional Info:</Text>
              <Text style={styles.additionalText}>{job.additional_info}</Text>
            </View>
          )}

          {/* Trip Details (Bus / Small Vehicle) */}
          {!!(job.trip_type || job.number_of_people || job.trip_direction) && (
            <View style={styles.tripDetailsSection}>
              <View style={styles.tripDetailsHeader}>
                <Feather name="navigation" size={16} color={COLORS.primary} />
                <Text style={styles.tripDetailsTitle}>Trip Details</Text>
              </View>
              <View style={styles.tripGrid}>
                {!!job.trip_type && (
                  <View style={styles.tripItem}>
                    <Feather name="map" size={14} color={COLORS.gray} />
                    <Text style={styles.tripItemLabel}>Trip Type</Text>
                    <Text style={styles.tripItemValue}>
                      {job.trip_type === 'short_trip' ? 'Short Trip' : 'Long Distance Trip'}
                    </Text>
                  </View>
                )}
                {!!job.number_of_people && (
                  <View style={styles.tripItem}>
                    <Feather name="users" size={14} color={COLORS.gray} />
                    <Text style={styles.tripItemLabel}>People</Text>
                    <Text style={styles.tripItemValue}>{job.number_of_people}</Text>
                  </View>
                )}
                {!!job.trip_direction && (
                  <View style={styles.tripItem}>
                    <Feather name="repeat" size={14} color={COLORS.gray} />
                    <Text style={styles.tripItemLabel}>Direction</Text>
                    <Text style={styles.tripItemValue}>
                      {job.trip_direction === 'one_way' ? 'One Way' : 'Return Trip'}
                    </Text>
                  </View>
                )}
                {!!job.travel_days && (
                  <View style={styles.tripItem}>
                    <Feather name="sun" size={14} color={COLORS.gray} />
                    <Text style={styles.tripItemLabel}>Days</Text>
                    <Text style={styles.tripItemValue}>{job.travel_days}</Text>
                  </View>
                )}
              </View>
              {!!job.return_date && (
                <View style={styles.returnDateRow}>
                  <Feather name="calendar" size={14} color={COLORS.primary} />
                  <Text style={styles.returnDateText}>Return Date: {job.return_date}</Text>
                </View>
              )}
              {!!job.special_requests && (
                <View style={styles.specialRequestsBox}>
                  <Text style={styles.specialRequestsLabel}>Special Requests</Text>
                  <Text style={styles.specialRequestsText}>{job.special_requests}</Text>
                </View>
              )}
            </View>
          )}
        </View>

        {/* Staff Transport — persistent commission notice shown at the top of the page */}
        {job.item_type === 'staff_transport' && (
          <View style={styles.staffTransportNoticeBanner}>
            <Feather name="alert-circle" size={16} color="#FFFFFF" />
            <Text style={styles.staffTransportNoticeBannerText}>
              {'Staff Transport job-20% app commission applies as the quoted amount will recur on your end without the app'}
            </Text>
          </View>
        )}

        {/* Staff Transport — people count + payment frequency info card */}
        {job.item_type === 'staff_transport' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Staff Transport Details</Text>
            <View style={styles.staffInfoGrid}>
              <View style={styles.staffInfoItem}>
                <Feather name="users" size={18} color={COLORS.primary} />
                <View style={styles.staffInfoBody}>
                  <Text style={styles.staffInfoLabel}>People</Text>
                  <Text style={styles.staffInfoValue}>{job.number_of_people || 'Not specified'}</Text>
                </View>
              </View>
              <View style={styles.staffInfoItem}>
                <Feather name={job.payment_frequency === 'weekly' ? 'calendar' : 'repeat'} size={18} color={COLORS.primary} />
                <View style={styles.staffInfoBody}>
                  <Text style={styles.staffInfoLabel}>Payment Frequency</Text>
                  <Text style={[styles.staffInfoValue, styles.staffInfoFreqBadge]}>
                    {job.payment_frequency === 'weekly' ? 'Weekly' : job.payment_frequency === 'monthly' ? 'Monthly' : 'Not specified'}
                  </Text>
                </View>
              </View>
            </View>
          </View>
        )}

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

        {/* My Quote Status */}
        {!!myQuote && (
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
                <Text style={styles.quoteLabel}>
                  {job.item_type === 'staff_transport' ? '20% Commission' : '8% Commission'}
                </Text>
                <Text style={styles.commissionValue}>-{job.currency_symbol}{myQuote.commission?.toFixed(2)}</Text>
              </View>
              <View style={styles.quoteAmountRow}>
                <Text style={styles.quoteLabel}>Your Earnings</Text>
                <Text style={styles.earningsValue}>
                  {job.currency_symbol}{myQuote.driver_earnings?.toFixed(2)}
                </Text>
              </View>
              {/* Labour surfaced on the driver's own quote card so they can
                  confirm what the customer will see. Hidden when unset. */}
              {typeof myQuote.labour === 'number' && myQuote.labour >= 0 && (
                <View style={styles.quoteAmountRow}>
                  <Text style={styles.quoteLabel}>Labour (extra people)</Text>
                  <Text style={styles.quoteAmountValue}>
                    {myQuote.labour === 0
                      ? 'Just you'
                      : `${myQuote.labour} extra ${myQuote.labour === 1 ? 'person' : 'people'}`}
                  </Text>
                </View>
              )}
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
                  setQuoteLabour(
                    typeof myQuote.labour === 'number'
                      ? String(myQuote.labour)
                      : '',
                  );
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

            {/* Staff Transport 20% commission alert */}
            {job.item_type === 'staff_transport' && (
              <View style={styles.staffTransportNotice}>
                <Feather name="alert-circle" size={18} color="#FFFFFF" />
                <View style={styles.staffTransportNoticeBody}>
                  <Text style={styles.staffTransportNoticeTitle}>Staff Transport — 20% Commission</Text>
                  <Text style={styles.staffTransportNoticeText}>
                    {'Staff Transport job-20% app commission applies as the quoted amount will recur on your end without the app'}
                  </Text>
                </View>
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
            {/* Optional labour headcount — extra people the driver plans to
                bring to the job. Numeric only; empty = not specified. The
                customer sees this on the quote card so manpower factors
                into their decision. */}
            <Input
              label="Labour — extra people (Optional)"
              placeholder="e.g. 2 (leave blank if just you)"
              value={quoteLabour}
              onChangeText={(txt) => {
                // Restrict to digits so we don't ship "twenty" to the
                // backend and lose the parse on the display side.
                const cleaned = txt.replace(/[^0-9]/g, '');
                setQuoteLabour(cleaned);
              }}
              keyboardType="number-pad"
              leftIcon="users"
              maxLength={2}
            />
            
            {!!quoteAmount && parseFloat(quoteAmount) > 0 && (
              <View style={styles.quotePreview}>
                <Text style={styles.quotePreviewTitle}>Quote Summary</Text>
                <View style={styles.quotePreviewRow}>
                  <Text>Quote Amount:</Text>
                  <Text>{job.currency_symbol}{parseFloat(quoteAmount).toFixed(2)}</Text>
                </View>
                <View style={styles.quotePreviewRow}>
                  <Text>{job.item_type === 'staff_transport' ? '20% Commission:' : '8% Commission:'}</Text>
                  <Text style={{ color: COLORS.danger }}>
                    -{job.currency_symbol}{(parseFloat(quoteAmount) * (job.item_type === 'staff_transport' ? 0.20 : 0.08)).toFixed(2)}
                  </Text>
                </View>
                <View style={[styles.quotePreviewRow, styles.quotePreviewTotal]}>
                  <Text style={{ fontWeight: '600' }}>Your Earnings:</Text>
                  <Text style={{ fontWeight: '600', color: COLORS.primary }}>
                    {job.currency_symbol}{(parseFloat(quoteAmount) * (job.item_type === 'staff_transport' ? 0.80 : 0.92)).toFixed(2)}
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

        {/* Report a Problem (after chat) */}
        {(job.status === 'paid' || job.job_started) && job.status !== 'completed' && isMyQuoteAccepted && (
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
        {!!job.job_started && job.status !== 'completed' && isMyQuoteAccepted && (
          <View style={styles.startedConfirmation}>
            <Feather name="play-circle" size={20} color={COLORS.info} />
            <Text style={styles.startedText}>Job is in progress</Text>
          </View>
        )}

        {/* ── Live Tracking Map (driver view) ───────────────────────────
            Shows driver's current GPS position + destination while job
            is active. Location is emitted to the backend WebSocket so
            users and admins can see it in real time.                    */}
        {!!job.job_started && job.status !== 'completed' && isMyQuoteAccepted && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Navigation</Text>
            <LiveTrackingMap
              driverLocation={driverLocation}
              destinationCoords={dropoffCoords}
              originCoords={pickupCoords}
              showOrigin={false}
              height={220}
            />
            {/* Distance / ETA row */}
            {!!driverLocation && !!dropoffCoords && (() => {
              const km = haversineKm(
                driverLocation.lat, driverLocation.lng,
                dropoffCoords.lat, dropoffCoords.lng
              );
              const etaMin = Math.ceil((km / 60) * 60); // 60 km/h avg
              return (
                <View style={styles.etaRow}>
                  <View style={styles.etaItem}>
                    <Feather name="navigation" size={16} color={COLORS.primary} />
                    <Text style={styles.etaLabel}>Distance to drop-off</Text>
                    <Text style={styles.etaValue}>{km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`}</Text>
                  </View>
                  <View style={styles.etaDivider} />
                  <View style={styles.etaItem}>
                    <Feather name="clock" size={16} color={COLORS.primary} />
                    <Text style={styles.etaLabel}>Est. time</Text>
                    <Text style={styles.etaValue}>{etaMin < 1 ? '<1 min' : `~${etaMin} min`}</Text>
                  </View>
                </View>
              );
            })()}
            {!locationPermGranted && (
              <View style={styles.locationNoPermBanner}>
                <Feather name="map-pin" size={14} color={COLORS.warning} />
                <Text style={styles.locationNoPermText}>
                  Enable location so your customer can track you live
                </Text>
                <TouchableOpacity onPress={() => Linking.openSettings()} activeOpacity={0.7}>
                  <Text style={styles.locationSettingsLink}>Settings</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}

        {/* Arrived at Dropoff Button — visible after start, before completion, before arrival logged */}
        {!!job.job_started && job.status !== 'completed' && isMyQuoteAccepted && !job.gps_arrived_at && (
          <TouchableOpacity
            style={styles.arrivedBtn}
            onPress={handleArrived}
            disabled={arriving}
            activeOpacity={0.7}
          >
            <Feather name="map-pin" size={20} color={COLORS.white} />
            <Text style={styles.arrivedBtnText}>
              {arriving ? 'Logging arrival...' : 'I\'ve Arrived at Dropoff'}
            </Text>
          </TouchableOpacity>
        )}

        {/* Arrival logged confirmation */}
        {!!job.gps_arrived_at && job.status !== 'completed' && (
          <View style={styles.arrivedBanner}>
            <Feather name="check-circle" size={18} color={COLORS.primary} />
            <Text style={styles.arrivedBannerText}>
              Arrival logged · waiting for customer to confirm completion
            </Text>
          </View>
        )}

        {/* Call Customer Button (after payment or when reported late) */}
        {(job.payment_status === 'paid' || job.reported_late) && !!job.job_poster?.phone && (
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

        {/* Cancel Job Button — only before the driver has started the job.
            Once started (`job.job_started`), cancellation is no longer
            allowed from the driver side; they must complete or use dispute. */}
        {isMyQuoteAccepted && !job.job_started && job.status !== 'completed' && (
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
      </KeyboardAwareScrollView>

      {/* Full Screen Image Viewer */}
      <ImageViewer
        visible={!!viewerImage}
        imageUri={viewerImage || ''}
        onClose={() => setViewerImage(null)}
      />

      {/* Pickup Photos Modal — required to start the job */}
      <Modal
        visible={showPickupPhotoModal}
        animationType="slide"
        transparent
        onRequestClose={() => !startingJob && setShowPickupPhotoModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Pickup Photos</Text>
              <TouchableOpacity
                onPress={() => !startingJob && setShowPickupPhotoModal(false)}
                disabled={startingJob}
              >
                <Feather name="x" size={24} color={COLORS.darkGray} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSubtitle}>
              Upload 1–3 photos of the items at pickup before starting the job.
            </Text>

            <View style={styles.photosRow}>
              {pickupPhotos.map((uri, idx) => (
                <View key={idx} style={styles.photoThumb}>
                  <Image source={{ uri }} style={styles.photoThumbImg} contentFit="cover" cachePolicy="memory-disk" />
                  <TouchableOpacity
                    style={styles.photoRemoveBtn}
                    onPress={() => removePickupPhoto(idx)}
                    disabled={startingJob}
                  >
                    <Feather name="x" size={14} color={COLORS.white} />
                  </TouchableOpacity>
                </View>
              ))}
              {pickupPhotos.length < 3 && (
                <TouchableOpacity
                  style={styles.addPhotoBtn}
                  onPress={pickPickupPhoto}
                  disabled={startingJob}
                >
                  <Feather name="camera" size={26} color={COLORS.primary} />
                  <Text style={styles.addPhotoText}>Add</Text>
                </TouchableOpacity>
              )}
            </View>

            <Text style={styles.photoCountText}>
              {pickupPhotos.length} of 3 photos uploaded
            </Text>

            <TouchableOpacity
              style={[
                styles.confirmStartBtn,
                pickupPhotos.length < 1 && styles.confirmStartBtnDisabled,
              ]}
              onPress={submitStartJob}
              disabled={startingJob || pickupPhotos.length < 1}
              activeOpacity={0.8}
            >
              <Feather name="play-circle" size={20} color={COLORS.white} />
              <Text style={styles.confirmStartText}>
                {startingJob ? 'Starting...' : 'Confirm & Start Job'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Drop-Off Photos Modal — required to mark arrival */}
      <Modal
        visible={showDropoffPhotoModal}
        animationType="slide"
        transparent
        onRequestClose={() => !arriving && setShowDropoffPhotoModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Drop-Off Photos</Text>
              <TouchableOpacity
                onPress={() => !arriving && setShowDropoffPhotoModal(false)}
                disabled={arriving}
              >
                <Feather name="x" size={24} color={COLORS.darkGray} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSubtitle}>
              Upload at least 2 photos of the items at the drop-off location as
              proof of delivery. These are visible to admin for verification.
            </Text>

            <View style={styles.photosRow}>
              {dropoffPhotos.map((uri, idx) => (
                <View key={idx} style={styles.photoThumb}>
                  <Image source={{ uri }} style={styles.photoThumbImg} contentFit="cover" cachePolicy="memory-disk" />
                  <TouchableOpacity
                    style={styles.photoRemoveBtn}
                    onPress={() => removeDropoffPhoto(idx)}
                    disabled={arriving}
                  >
                    <Feather name="x" size={14} color={COLORS.white} />
                  </TouchableOpacity>
                </View>
              ))}
              {dropoffPhotos.length < 5 && (
                <TouchableOpacity
                  style={styles.addPhotoBtn}
                  onPress={pickDropoffPhoto}
                  disabled={arriving}
                >
                  <Feather name="camera" size={26} color={COLORS.primary} />
                  <Text style={styles.addPhotoText}>Add</Text>
                </TouchableOpacity>
              )}
            </View>

            <Text style={styles.photoCountText}>
              {dropoffPhotos.length} uploaded (minimum 2 required)
            </Text>

            <TouchableOpacity
              style={[
                styles.confirmStartBtn,
                dropoffPhotos.length < 2 && styles.confirmStartBtnDisabled,
              ]}
              onPress={submitArrived}
              disabled={arriving || dropoffPhotos.length < 2}
              activeOpacity={0.8}
            >
              <Feather name="map-pin" size={20} color={COLORS.white} />
              <Text style={styles.confirmStartText}>
                {arriving ? 'Submitting...' : 'Confirm Drop-Off'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Report a Problem modal */}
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
  syncBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 14,
    backgroundColor: COLORS.warning,
  },
  syncBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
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
  staffTransportNotice: {
    flexDirection: 'row',
    backgroundColor: '#DC2626',
    borderRadius: SIZES.radius,
    padding: 14,
    marginBottom: 16,
    gap: 12,
    alignItems: 'flex-start',
  },
  staffTransportNoticeBody: {
    flex: 1,
  },
  staffTransportNoticeTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 4,
  },
  staffTransportNoticeText: {
    fontSize: 12.5,
    color: '#FEE2E2',
    lineHeight: 18,
  },
  staffTransportNoticeBanner: {
    flexDirection: 'row',
    backgroundColor: '#DC2626',
    borderRadius: SIZES.radius,
    padding: 12,
    marginBottom: 12,
    gap: 10,
    alignItems: 'center',
  },
  staffTransportNoticeBannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
    lineHeight: 18,
  },
  staffInfoGrid: {
    gap: 14,
  },
  staffInfoItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  staffInfoBody: {
    flex: 1,
  },
  staffInfoLabel: {
    fontSize: 12,
    color: COLORS.gray,
    marginBottom: 2,
  },
  staffInfoValue: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.dark,
  },
  staffInfoFreqBadge: {
    color: COLORS.primary,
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
  etaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius,
    padding: 12,
    marginTop: 10,
    gap: 0,
  },
  etaItem: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  etaDivider: {
    width: 1,
    height: 40,
    backgroundColor: COLORS.lightGray,
    marginHorizontal: 8,
  },
  etaLabel: {
    fontSize: 11,
    color: COLORS.gray,
    textAlign: 'center',
  },
  etaValue: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.primary,
  },
  locationNoPermBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.warning + '15',
    borderRadius: SIZES.radius,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 8,
  },
  locationNoPermText: {
    flex: 1,
    fontSize: 12,
    color: COLORS.darkGray,
  },
  locationSettingsLink: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
    textDecorationLine: 'underline',
  },
  arrivedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.warning,
    borderRadius: SIZES.radius,
    paddingVertical: 14,
    marginBottom: 12,
    gap: 8,
  },
  arrivedBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.white,
  },
  arrivedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary + '12',
    borderRadius: SIZES.radius,
    paddingVertical: 12,
    paddingHorizontal: 12,
    marginBottom: 12,
    gap: 8,
  },
  arrivedBannerText: {
    fontSize: 13,
    color: COLORS.primary,
    fontWeight: '500',
    flex: 1,
  },
  reportProblemSection: {
    marginTop: 4,
    marginBottom: 16,
  },
  reportProblemBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    gap: 6,
    marginBottom: 12,
  },
  reportProblemText: {
    fontSize: 13,
    color: COLORS.warning,
    fontWeight: '600',
  },
  disputeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.warning + '12',
    borderRadius: SIZES.radius,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 12,
    gap: 6,
  },
  disputeBannerText: {
    fontSize: 12,
    color: COLORS.warning,
    fontWeight: '600',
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
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: 32,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.black,
  },
  modalSubtitle: {
    fontSize: 13,
    color: COLORS.gray,
    marginBottom: 16,
    lineHeight: 18,
  },
  photosRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 8,
  },
  photoThumb: {
    width: 90,
    height: 90,
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
  },
  photoThumbImg: {
    width: '100%',
    height: '100%',
  },
  photoRemoveBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    backgroundColor: COLORS.danger,
    borderRadius: 12,
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addPhotoBtn: {
    width: 90,
    height: 90,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  addPhotoText: {
    fontSize: 12,
    color: COLORS.primary,
    fontWeight: '600',
  },
  photoCountText: {
    fontSize: 12,
    color: COLORS.gray,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 16,
  },
  confirmStartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius,
    paddingVertical: 14,
    gap: 8,
  },
  confirmStartBtnDisabled: {
    backgroundColor: COLORS.lightGray,
  },
  confirmStartText: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.white,
  },
});
