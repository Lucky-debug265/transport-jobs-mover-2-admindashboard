import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Modal,
  Image,
  Alert,
  Linking,
  Platform,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { adminAPI, locationAPI } from '../../src/services/api';
import { subscribeToRoom } from '../../src/services/socket';
import { LiveTrackingMap, LatLng } from '../../src/components/LiveTrackingMap';

interface InProgressJob {
  id: string;
  job_id_short: string;
  user_name: string;
  driver_name: string;
  amount_paid: number;
  // Extra people the driver committed to bring (from the accepted quote's
  // labour field). Null when the driver skipped it on the quote.
  labour?: number | null;
  currency_symbol: string;
  item_type: string;
  status: string;
  pickup_checkbox: boolean;
  driver_dropoff_checkbox: boolean;
  complete_checkbox: boolean;
  badge: string;
  started_at: string | null;
  completed_at: string | null;
  pickup_location: string;
  dropoff_location: string;
  pickup_photos: string[];
  dropoff_photos: string[];
  gps_mismatch_at_start?: boolean;
  gps_mismatch_at_arrival?: boolean;
  start_gps_distance_m?: number | null;
  arrival_gps_distance_m?: number | null;
  not_started?: boolean;
  auto_completed?: boolean;
  gps_arrived_at?: string | null;
  cancelled_mid_job?: boolean;
  cancelled_at?: string | null;
  cancelled_by?: string | null;
  has_open_dispute?: boolean;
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
  people: 'People',
};

export default function InProgressScreen() {
  const insets = useSafeAreaInsets();

  const [jobs, setJobs] = useState<InProgressJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [photoViewer, setPhotoViewer] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // ── Live tracking modal state ─────────────────────────────────────────
  const [trackingJobId, setTrackingJobId] = useState<string | null>(null);
  const [trackingJob, setTrackingJob] = useState<InProgressJob | null>(null);
  const [driverLiveLocation, setDriverLiveLocation] = useState<LatLng | null>(null);
  const [dropoffCoords, setDropoffCoords] = useState<LatLng | null>(null);

  // Subscribe / unsubscribe to location WS when a job is selected.
  useEffect(() => {
    if (!trackingJobId) {
      setDriverLiveLocation(null);
      setDropoffCoords(null);
      return;
    }
    const job = jobs.find((j) => j.id === trackingJobId) || null;
    setTrackingJob(job);

    // Geocode dropoff address.
    if (job?.dropoff_location) {
      locationAPI.geocode(job.dropoff_location).then((res) => {
        if (res?.data) setDropoffCoords({ lat: res.data.lat, lng: res.data.lng });
      }).catch(() => {});
    }

    // Seed from last-known DB position.
    locationAPI.getDriverLocation(trackingJobId).then((res) => {
      const loc = res?.data;
      if (loc?.lat != null) setDriverLiveLocation({ lat: loc.lat, lng: loc.lng });
    }).catch(() => {});

    // Subscribe to live updates.
    const unsub = subscribeToRoom(`location:${trackingJobId}`, (msg) => {
      if (msg?.type === 'location_update' && msg.lat != null) {
        setDriverLiveLocation({ lat: msg.lat, lng: msg.lng });
      }
    }, { useAdminToken: true });

    return () => {
      unsub();
    };
  }, [trackingJobId]);

  const loadData = async () => {
    try {
      const res = await adminAPI.getInProgress();
      setJobs(res.data);
    } catch (e) {
      console.error('Error loading in-progress jobs', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
    const id = setInterval(loadData, 30000);
    return () => clearInterval(id);
  }, []);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadData();
  }, []);

  const handleToggle = (job: InProgressJob, which: 'pickup' | 'complete') => {
    const current = which === 'pickup' ? job.pickup_checkbox : job.complete_checkbox;
    const next = !current;
    Alert.alert(
      'Admin Override',
      `${next ? 'Tick' : 'Untick'} the ${which === 'pickup' ? 'Pickup' : 'Complete'} checkbox for job #${job.job_id_short}? This action will be logged.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm',
          onPress: async () => {
            setTogglingId(`${job.id}-${which}`);
            try {
              await adminAPI.toggleCheckbox(job.id, which, next);
              loadData();
            } catch (e: any) {
              Alert.alert('Error', e.response?.data?.detail || 'Failed to update');
            } finally {
              setTogglingId(null);
            }
          },
        },
      ]
    );
  };

  const renderCheckbox = (job: InProgressJob, which: 'pickup' | 'complete') => {
    const checked = which === 'pickup' ? job.pickup_checkbox : job.complete_checkbox;
    const isToggling = togglingId === `${job.id}-${which}`;
    return (
      <TouchableOpacity
        style={[styles.checkbox, checked && styles.checkboxChecked]}
        onPress={() => handleToggle(job, which)}
        disabled={isToggling}
        activeOpacity={0.7}
      >
        {isToggling ? (
          <ActivityIndicator size="small" color={checked ? COLORS.white : COLORS.primary} />
        ) : (
          checked && <Feather name="check" size={14} color={COLORS.white} />
        )}
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <Header title="In Progress" showBack />

      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[COLORS.primary]}
            />
          }
        >
          <View style={styles.summaryRow}>
            <Text style={styles.summaryText}>{jobs.length} job{jobs.length !== 1 ? 's' : ''}</Text>
          </View>

          {jobs.length === 0 ? (
            <View style={styles.emptyState}>
              <Feather name="inbox" size={56} color={COLORS.lightGray} />
              <Text style={styles.emptyTitle}>No active jobs</Text>
              <Text style={styles.emptyText}>
                Drivers haven&apos;t started any paid jobs yet. Completed jobs are auto-removed 1 hour after completion.
              </Text>
            </View>
          ) : (
            jobs.map((job) => {
              const isCompleted = job.badge === 'Completed';
              const isCancelledMid = job.badge === 'Cancelled Mid-Job';
              const isUnderReview = job.badge === 'Under Review';
              return (
                <View key={job.id} style={styles.card}>
                  <View style={styles.cardHeader}>
                    <View style={styles.idCol}>
                      <Text style={styles.jobIdLabel}>Job ID</Text>
                      <Text style={styles.jobId}>#{job.job_id_short}</Text>
                    </View>
                    <View style={styles.cardHeaderRight}>
                      {/* Track button — only for active in-progress jobs */}
                      {job.badge === 'In Progress' && (
                        <TouchableOpacity
                          style={styles.trackBtn}
                          onPress={() => setTrackingJobId(job.id)}
                          activeOpacity={0.7}
                        >
                          <Feather name="navigation" size={13} color={COLORS.white} />
                          <Text style={styles.trackBtnText}>Track</Text>
                        </TouchableOpacity>
                      )}
                      <View
                        style={[
                          styles.badge,
                          isCancelledMid
                            ? styles.badgeCancelled
                            : isUnderReview
                              ? styles.badgeUnderReview
                              : isCompleted
                                ? styles.badgeCompleted
                                : styles.badgeInProgress,
                        ]}
                      >
                        <Text
                          style={[
                            styles.badgeText,
                            isCancelledMid
                              ? styles.badgeTextCancelled
                              : isUnderReview
                                ? styles.badgeTextUnderReview
                                : isCompleted
                                  ? styles.badgeTextCompleted
                                  : styles.badgeTextInProgress,
                          ]}
                        >
                          {job.badge}
                        </Text>
                      </View>
                    </View>
                  </View>

                  {/* Phase 2 flag badges */}
                  {(job.gps_mismatch_at_start || job.gps_mismatch_at_arrival || job.not_started || job.auto_completed) && (
                    <View style={styles.flagsRow}>
                      {job.not_started && (
                        <View style={[styles.flagBadge, styles.flagDanger]}>
                          <Feather name="alert-triangle" size={11} color={COLORS.white} />
                          <Text style={styles.flagText}>Not Started</Text>
                        </View>
                      )}
                      {job.gps_mismatch_at_start && (
                        <View style={[styles.flagBadge, styles.flagWarning]}>
                          <Feather name="map-pin" size={11} color={COLORS.white} />
                          <Text style={styles.flagText}>
                            GPS mismatch at start{job.start_gps_distance_m ? ` (${Math.round(job.start_gps_distance_m)}m)` : ''}
                          </Text>
                        </View>
                      )}
                      {job.gps_mismatch_at_arrival && (
                        <View style={[styles.flagBadge, styles.flagWarning]}>
                          <Feather name="map-pin" size={11} color={COLORS.white} />
                          <Text style={styles.flagText}>
                            GPS mismatch at dropoff{job.arrival_gps_distance_m ? ` (${Math.round(job.arrival_gps_distance_m)}m)` : ''}
                          </Text>
                        </View>
                      )}
                      {job.auto_completed && (
                        <View style={[styles.flagBadge, styles.flagInfo]}>
                          <Feather name="clock" size={11} color={COLORS.white} />
                          <Text style={styles.flagText}>Auto-completed</Text>
                        </View>
                      )}
                    </View>
                  )}

                  <View style={styles.row}>
                    <Feather name="user" size={14} color={COLORS.gray} />
                    <Text style={styles.rowLabel}>Customer:</Text>
                    <Text style={styles.rowValue}>{job.user_name}</Text>
                  </View>
                  <View style={styles.row}>
                    <Feather name="truck" size={14} color={COLORS.gray} />
                    <Text style={styles.rowLabel}>Driver:</Text>
                    <Text style={styles.rowValue}>{job.driver_name}</Text>
                  </View>
                  <View style={styles.row}>
                    <Feather name="dollar-sign" size={14} color={COLORS.gray} />
                    <Text style={styles.rowLabel}>Paid:</Text>
                    <Text style={styles.rowValue}>
                      {job.currency_symbol}{job.amount_paid.toFixed(2)}
                    </Text>
                  </View>
                  {!!job.item_type && (
                    <View style={styles.row}>
                      <Feather name="box" size={14} color={COLORS.gray} />
                      <Text style={styles.rowLabel}>Item:</Text>
                      <Text style={styles.rowValue}>
                        {ITEM_TYPE_LABELS[job.item_type] || job.item_type}
                      </Text>
                    </View>
                  )}
                  {/* Labour surfaced from the accepted quote. Rendered only
                      when the driver actually specified a value so old
                      quotes without the field don't display "null". */}
                  {typeof job.labour === 'number' && job.labour >= 0 && (
                    <View style={styles.row}>
                      <Feather name="users" size={14} color={COLORS.gray} />
                      <Text style={styles.rowLabel}>Extra people:</Text>
                      <Text style={styles.rowValue}>
                        {job.labour === 0
                          ? 'Just the driver'
                          : `${job.labour} extra ${job.labour === 1 ? 'person' : 'people'}`}
                      </Text>
                    </View>
                  )}

                  {/* Checkboxes — Pickup (driver action), Driver Drop-Off
                      (auto-ticked when driver uploads ≥2 dropoff photos),
                      and Complete (admin/user confirmation). The drop-off
                      box is intentionally read-only because it's tied 1:1
                      to the driver's photo proof submission. */}
                  <View style={styles.checkboxRow}>
                    <View style={styles.checkboxItem}>
                      {renderCheckbox(job, 'pickup')}
                      <Text style={styles.checkboxLabel}>Pickup</Text>
                    </View>
                    <View style={styles.checkboxItem}>
                      <View
                        style={[
                          styles.checkbox,
                          styles.checkboxReadonly,
                          job.driver_dropoff_checkbox && styles.checkboxChecked,
                        ]}
                      >
                        {job.driver_dropoff_checkbox && (
                          <Feather name="check" size={14} color={COLORS.white} />
                        )}
                      </View>
                      <Text style={styles.checkboxLabel}>Driver Drop-Off</Text>
                    </View>
                    <View style={styles.checkboxItem}>
                      {renderCheckbox(job, 'complete')}
                      <Text style={styles.checkboxLabel}>Complete</Text>
                    </View>
                  </View>

                  {/* Pickup photos */}
                  {job.pickup_photos && job.pickup_photos.length > 0 && (
                    <View style={styles.photosSection}>
                      <Text style={styles.photosTitle}>
                        Pickup photos ({job.pickup_photos.length})
                      </Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                        {job.pickup_photos.map((uri, idx) => (
                          <TouchableOpacity
                            key={idx}
                            onPress={() => setPhotoViewer(uri)}
                            activeOpacity={0.8}
                            style={styles.photoThumb}
                          >
                            <Image source={{ uri }} style={styles.photoThumbImg} />
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    </View>
                  )}

                  {/* Driver Drop Off Photos — submitted when driver marks
                      arrival at the drop-off location. Required for admin
                      verification. Tap a thumbnail to view full screen +
                      download. */}
                  {job.dropoff_photos && job.dropoff_photos.length > 0 && (
                    <View style={[styles.photosSection, styles.photosSectionAlt]}>
                      <Text style={styles.photosTitle}>
                        Driver Drop Off Photos ({job.dropoff_photos.length})
                      </Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                        {job.dropoff_photos.map((uri, idx) => (
                          <TouchableOpacity
                            key={idx}
                            onPress={() => setPhotoViewer(uri)}
                            activeOpacity={0.8}
                            style={styles.photoThumb}
                          >
                            <Image source={{ uri }} style={styles.photoThumbImg} />
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    </View>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Photo viewer — full-screen, with download button */}
      {/* ── Live Tracking Modal (admin) ───────────────────────────────
          Opens when admin taps the green "Track" button on an active job.
          Shows the driver's real-time GPS position on a map.           */}
      <Modal
        visible={!!trackingJobId}
        transparent
        animationType="slide"
        onRequestClose={() => setTrackingJobId(null)}
      >
        <View style={styles.trackModalOverlay}>
          <View style={styles.trackModal}>
            <View style={styles.trackModalHeader}>
              <View style={styles.trackModalTitleRow}>
                <Feather name="navigation" size={18} color={COLORS.primary} />
                <Text style={styles.trackModalTitle}>
                  Live Tracking — {trackingJob ? `#${trackingJob.job_id_short}` : ''}
                </Text>
                {driverLiveLocation && (
                  <View style={styles.liveIndicatorDot} />
                )}
              </View>
              <TouchableOpacity
                style={styles.trackModalClose}
                onPress={() => setTrackingJobId(null)}
                activeOpacity={0.7}
              >
                <Feather name="x" size={22} color={COLORS.darkGray} />
              </TouchableOpacity>
            </View>

            {trackingJob && (
              <View style={styles.trackModalInfo}>
                <Text style={styles.trackModalInfoText} numberOfLines={1}>
                  <Text style={{ fontWeight: '700' }}>Driver: </Text>
                  {trackingJob.driver_name}
                </Text>
                <Text style={styles.trackModalInfoText} numberOfLines={1}>
                  <Text style={{ fontWeight: '700' }}>Drop-off: </Text>
                  {trackingJob.dropoff_location}
                </Text>
              </View>
            )}

            <LiveTrackingMap
              driverLocation={driverLiveLocation}
              destinationCoords={dropoffCoords}
              height={340}
              title=""
            />

            {!driverLiveLocation && (
              <View style={styles.trackModalWaiting}>
                <ActivityIndicator size="small" color={COLORS.primary} />
                <Text style={styles.trackModalWaitingText}>
                  Waiting for driver location…
                </Text>
              </View>
            )}
          </View>
        </View>
      </Modal>

      <Modal visible={!!photoViewer} transparent animationType="fade" onRequestClose={() => setPhotoViewer(null)}>
        <View style={styles.photoViewerOverlay}>
          <View style={styles.photoViewerHeader}>
            <TouchableOpacity
              style={styles.photoViewerActionBtn}
              onPress={() => {
                if (!photoViewer) return;
                // Download support: on web open a temporary anchor with the
                // download attribute (base64 data URIs are downloadable as-is).
                // On native we fall back to Linking to open the image which
                // most browsers/galleries can save from.
                try {
                  if (Platform.OS === 'web' && typeof document !== 'undefined') {
                    const a = document.createElement('a');
                    a.href = photoViewer;
                    a.download = `dropoff_photo_${Date.now()}.jpg`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                  } else {
                    Linking.openURL(photoViewer).catch(() => {
                      Alert.alert('Download', 'Long-press the image to save it to your device.');
                    });
                  }
                } catch {
                  Alert.alert('Download', 'Long-press the image to save it to your device.');
                }
              }}
            >
              <Feather name="download" size={20} color={COLORS.white} />
              <Text style={styles.photoViewerActionText}>Download</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.photoViewerClose} onPress={() => setPhotoViewer(null)}>
              <Feather name="x" size={28} color={COLORS.white} />
            </TouchableOpacity>
          </View>
          {photoViewer && (
            <Image source={{ uri: photoViewer }} style={styles.photoViewerImg} resizeMode="contain" />
          )}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  loadingContainer: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { flex: 1 },
  content: { padding: 16 },
  summaryRow: { marginBottom: 12 },
  summaryText: { fontSize: 13, color: COLORS.gray, fontWeight: '500' },
  emptyState: { alignItems: 'center', paddingVertical: 80 },
  emptyTitle: { marginTop: 12, fontSize: 17, fontWeight: '600', color: COLORS.darkGray },
  emptyText: {
    marginTop: 6,
    fontSize: 13,
    color: COLORS.gray,
    textAlign: 'center',
    paddingHorizontal: 32,
    lineHeight: 18,
  },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radius,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.lightGray,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  cardHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  trackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.primary,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  trackBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.white,
  },
  trackModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  trackModal: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: 32,
  },
  trackModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  trackModalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  trackModalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.black,
  },
  trackModalClose: {
    padding: 4,
  },
  trackModalInfo: {
    gap: 4,
    marginBottom: 12,
  },
  trackModalInfoText: {
    fontSize: 13,
    color: COLORS.darkGray,
  },
  trackModalWaiting: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 8,
  },
  trackModalWaitingText: {
    fontSize: 13,
    color: COLORS.gray,
  },
  liveIndicatorDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#22C55E',
  },
  idCol: {},
  jobIdLabel: { fontSize: 10, color: COLORS.gray, textTransform: 'uppercase', fontWeight: '600' },
  jobId: { fontSize: 16, fontWeight: '700', color: COLORS.black, marginTop: 2 },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  badgeInProgress: { backgroundColor: COLORS.primary + '15' },
  badgeCompleted: { backgroundColor: COLORS.gray + '20' },
  badgeCancelled: { backgroundColor: COLORS.danger + '15' },
  badgeUnderReview: { backgroundColor: COLORS.warning + '20' },
  badgeText: { fontSize: 11, fontWeight: '700' },
  badgeTextInProgress: { color: COLORS.primary },
  badgeTextCompleted: { color: COLORS.darkGray },
  badgeTextCancelled: { color: COLORS.danger },
  badgeTextUnderReview: { color: COLORS.warning },
  flagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
    marginBottom: 4,
  },
  flagBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  flagDanger: { backgroundColor: COLORS.danger },
  flagWarning: { backgroundColor: COLORS.warning },
  flagInfo: { backgroundColor: COLORS.info },
  flagText: {
    color: COLORS.white,
    fontSize: 10,
    fontWeight: '700',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 3 },
  rowLabel: { fontSize: 12, color: COLORS.gray, fontWeight: '500' },
  rowValue: { fontSize: 13, color: COLORS.black, fontWeight: '500', flex: 1 },
  checkboxRow: {
    flexDirection: 'column',
    gap: 10,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
  },
  checkboxItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: COLORS.gray,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.white,
  },
  checkboxChecked: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  checkboxReadonly: {
    // Read-only indicator — slightly muted border to signal that this is
    // auto-driven by the driver's drop-off photo submission and cannot be
    // toggled by the admin directly.
    borderStyle: 'dashed',
  },
  checkboxLabel: { fontSize: 13, color: COLORS.darkGray, fontWeight: '600' },
  photosSection: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
  },
  photosTitle: { fontSize: 12, color: COLORS.gray, fontWeight: '600', marginBottom: 8 },
  photoThumb: {
    width: 70,
    height: 70,
    borderRadius: 8,
    overflow: 'hidden',
    marginRight: 8,
  },
  photoThumbImg: { width: '100%', height: '100%' },
  photosSectionAlt: {
    // Slight tint distinguishes drop-off photos from pickup photos visually.
    backgroundColor: COLORS.info + '08',
    marginHorizontal: -12,
    paddingHorizontal: 12,
    paddingBottom: 12,
    borderRadius: 8,
  },
  photoViewerOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center', alignItems: 'center' },
  photoViewerHeader: {
    position: 'absolute',
    top: 50,
    left: 16,
    right: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    zIndex: 10,
  },
  photoViewerActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 22,
  },
  photoViewerActionText: { color: COLORS.white, fontSize: 13, fontWeight: '600' },
  photoViewerClose: { padding: 8 },
  photoViewerImg: { width: '100%', height: '90%' },
});
