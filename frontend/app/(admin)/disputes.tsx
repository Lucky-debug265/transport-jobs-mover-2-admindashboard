import React, { useEffect, useState, useCallback } from 'react';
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
  TextInput,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { adminAPI } from '../../src/services/api';

interface Dispute {
  id: string;
  job_id: string;
  job_id_short: string;
  opened_by_type: string;
  opened_by_name: string;
  description: string;
  photos: string[];
  status: string;
  created_at: string;
  resolved_at?: string | null;
  resolution_notes?: string | null;
  job_status?: string | null;
  item_type?: string | null;
}

export default function DisputesScreen() {
  const insets = useSafeAreaInsets();
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [selected, setSelected] = useState<Dispute | null>(null);
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [resolving, setResolving] = useState(false);
  const [photoViewer, setPhotoViewer] = useState<string | null>(null);

  const load = async () => {
    try {
      const status = filter === 'all' ? undefined : filter;
      const res = await adminAPI.getDisputes(status as any);
      setDisputes(res.data);
    } catch (e) {
      console.error('Error loading disputes', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    load();
  }, [filter]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    load();
  }, [filter]);

  const submitResolution = async () => {
    if (!selected) return;
    setResolving(true);
    try {
      await adminAPI.resolveDispute(selected.id, resolutionNotes.trim());
      setSelected(null);
      setResolutionNotes('');
      Alert.alert('Resolved', 'Dispute has been marked as resolved.');
      load();
    } catch (e: any) {
      Alert.alert('Error', e.response?.data?.detail || 'Failed to resolve');
    } finally {
      setResolving(false);
    }
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <Header title="Disputes" showBack />

      {/* Filter tabs */}
      <View style={styles.filterRow}>
        {(['open', 'resolved', 'all'] as const).map(f => (
          <TouchableOpacity
            key={f}
            style={[styles.filterChip, filter === f && styles.filterChipActive]}
            onPress={() => setFilter(f)}
          >
            <Text style={[styles.filterText, filter === f && styles.filterTextActive]}>
              {f === 'all' ? 'All' : f === 'open' ? 'Open' : 'Resolved'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
        >
          <Text style={styles.summary}>{disputes.length} dispute{disputes.length !== 1 ? 's' : ''}</Text>

          {disputes.length === 0 ? (
            <View style={styles.emptyState}>
              <Feather name="inbox" size={56} color={COLORS.lightGray} />
              <Text style={styles.emptyTitle}>No disputes</Text>
              <Text style={styles.emptyText}>
                {filter === 'open' ? "There are no open disputes right now." : "No disputes match this filter."}
              </Text>
            </View>
          ) : (
            disputes.map(d => {
              const isOpen = d.status === 'open';
              return (
                <View key={d.id} style={styles.card}>
                  <View style={styles.cardHeader}>
                    <View>
                      <Text style={styles.jobIdLabel}>Job ID</Text>
                      <Text style={styles.jobId}>#{d.job_id_short}</Text>
                    </View>
                    <View style={[styles.badge, isOpen ? styles.badgeOpen : styles.badgeResolved]}>
                      <Text style={[styles.badgeText, isOpen ? styles.badgeTextOpen : styles.badgeTextResolved]}>
                        {isOpen ? 'OPEN' : 'RESOLVED'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.row}>
                    <Feather name={d.opened_by_type === 'driver' ? 'truck' : 'user'} size={14} color={COLORS.gray} />
                    <Text style={styles.rowLabel}>Opened by:</Text>
                    <Text style={styles.rowValue}>{d.opened_by_name} ({d.opened_by_type})</Text>
                  </View>

                  <View style={styles.row}>
                    <Feather name="clock" size={14} color={COLORS.gray} />
                    <Text style={styles.rowLabel}>Created:</Text>
                    <Text style={styles.rowValue}>{new Date(d.created_at).toLocaleString()}</Text>
                  </View>

                  <View style={styles.descBox}>
                    <Text style={styles.descLabel}>Issue</Text>
                    <Text style={styles.descText}>{d.description}</Text>
                  </View>

                  {d.photos && d.photos.length > 0 && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
                      {d.photos.map((uri, idx) => (
                        <TouchableOpacity key={idx} onPress={() => setPhotoViewer(uri)} style={styles.photoThumb}>
                          <Image source={{ uri }} style={styles.photoThumbImg} />
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  )}

                  {!isOpen && d.resolution_notes && (
                    <View style={styles.resolutionBox}>
                      <Text style={styles.resolutionLabel}>Resolution</Text>
                      <Text style={styles.resolutionText}>{d.resolution_notes}</Text>
                      {d.resolved_at && (
                        <Text style={styles.resolvedAt}>{new Date(d.resolved_at).toLocaleString()}</Text>
                      )}
                    </View>
                  )}

                  {isOpen && (
                    <TouchableOpacity
                      style={styles.resolveBtn}
                      onPress={() => {
                        setSelected(d);
                        setResolutionNotes('');
                      }}
                      activeOpacity={0.8}
                    >
                      <Feather name="check-circle" size={16} color={COLORS.white} />
                      <Text style={styles.resolveBtnText}>Resolve</Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Resolve modal */}
      <Modal visible={!!selected} transparent animationType="slide" onRequestClose={() => !resolving && setSelected(null)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.overlay}
        >
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Resolve Dispute</Text>
              <TouchableOpacity onPress={() => !resolving && setSelected(null)}>
                <Feather name="x" size={24} color={COLORS.darkGray} />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalSubtitle}>
              Resolution notes for job #{selected?.job_id_short}. (Optional but recommended.)
            </Text>
            <TextInput
              style={styles.modalInput}
              multiline
              numberOfLines={4}
              value={resolutionNotes}
              onChangeText={setResolutionNotes}
              placeholder="What was the resolution?"
              placeholderTextColor={COLORS.gray}
            />
            <TouchableOpacity
              style={[styles.confirmBtn, resolving && { opacity: 0.6 }]}
              onPress={submitResolution}
              disabled={resolving}
            >
              <Feather name="check" size={18} color={COLORS.white} />
              <Text style={styles.confirmBtnText}>{resolving ? 'Resolving...' : 'Confirm Resolution'}</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Full-screen photo viewer */}
      <Modal visible={!!photoViewer} transparent animationType="fade" onRequestClose={() => setPhotoViewer(null)}>
        <View style={styles.photoViewerOverlay}>
          <TouchableOpacity style={styles.photoViewerClose} onPress={() => setPhotoViewer(null)}>
            <Feather name="x" size={28} color={COLORS.white} />
          </TouchableOpacity>
          {photoViewer && <Image source={{ uri: photoViewer }} style={styles.photoViewerImg} resizeMode="contain" />}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  loadingContainer: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  filterRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: COLORS.white, borderBottomWidth: 1, borderBottomColor: COLORS.lightGray },
  filterChip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, backgroundColor: COLORS.background },
  filterChipActive: { backgroundColor: COLORS.primary },
  filterText: { fontSize: 13, color: COLORS.darkGray, fontWeight: '600' },
  filterTextActive: { color: COLORS.white },
  scroll: { flex: 1 },
  content: { padding: 16 },
  summary: { fontSize: 13, color: COLORS.gray, fontWeight: '500', marginBottom: 12 },
  emptyState: { alignItems: 'center', paddingVertical: 80 },
  emptyTitle: { marginTop: 12, fontSize: 17, fontWeight: '600', color: COLORS.darkGray },
  emptyText: { marginTop: 6, fontSize: 13, color: COLORS.gray, textAlign: 'center', paddingHorizontal: 32 },
  card: { backgroundColor: COLORS.white, borderRadius: SIZES.radius, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: COLORS.lightGray },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: COLORS.lightGray },
  jobIdLabel: { fontSize: 10, color: COLORS.gray, textTransform: 'uppercase', fontWeight: '600' },
  jobId: { fontSize: 16, fontWeight: '700', color: COLORS.black, marginTop: 2 },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  badgeOpen: { backgroundColor: COLORS.warning + '20' },
  badgeResolved: { backgroundColor: COLORS.gray + '20' },
  badgeText: { fontSize: 10, fontWeight: '800' },
  badgeTextOpen: { color: COLORS.warning },
  badgeTextResolved: { color: COLORS.darkGray },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 3 },
  rowLabel: { fontSize: 12, color: COLORS.gray, fontWeight: '500' },
  rowValue: { fontSize: 13, color: COLORS.black, fontWeight: '500', flex: 1 },
  descBox: { marginTop: 10, padding: 10, backgroundColor: COLORS.background, borderRadius: 8 },
  descLabel: { fontSize: 11, color: COLORS.gray, fontWeight: '700', marginBottom: 4, textTransform: 'uppercase' },
  descText: { fontSize: 13, color: COLORS.black, lineHeight: 19 },
  photoThumb: { width: 70, height: 70, borderRadius: 8, overflow: 'hidden', marginRight: 8 },
  photoThumbImg: { width: '100%', height: '100%' },
  resolutionBox: { marginTop: 10, padding: 10, backgroundColor: COLORS.primary + '10', borderRadius: 8, borderLeftWidth: 3, borderLeftColor: COLORS.primary },
  resolutionLabel: { fontSize: 11, color: COLORS.primary, fontWeight: '700', marginBottom: 4, textTransform: 'uppercase' },
  resolutionText: { fontSize: 13, color: COLORS.black, lineHeight: 19 },
  resolvedAt: { fontSize: 11, color: COLORS.gray, marginTop: 6 },
  resolveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.primary, borderRadius: SIZES.radius, paddingVertical: 11, marginTop: 10, gap: 8 },
  resolveBtnText: { fontSize: 14, fontWeight: '700', color: COLORS.white },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: COLORS.white, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 32 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  modalTitle: { fontSize: 18, fontWeight: '700', color: COLORS.black },
  modalSubtitle: { fontSize: 13, color: COLORS.gray, marginBottom: 12 },
  modalInput: { backgroundColor: COLORS.background, borderRadius: SIZES.radius, padding: 12, fontSize: 14, color: COLORS.black, minHeight: 100, textAlignVertical: 'top', marginBottom: 16 },
  confirmBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.primary, borderRadius: SIZES.radius, paddingVertical: 14, gap: 8 },
  confirmBtnText: { fontSize: 15, fontWeight: '700', color: COLORS.white },
  photoViewerOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center', alignItems: 'center' },
  photoViewerClose: { position: 'absolute', top: 50, right: 20, zIndex: 10, padding: 8 },
  photoViewerImg: { width: '100%', height: '90%' },
});
