import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Modal,
  Image,
  Alert,
  TextInput,
  Platform,
  KeyboardAvoidingView,
  ScrollView,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { adminAPI } from '../../src/services/api';
import { formatLocalDateTime } from '../../src/utils/relativeTime';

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
  chat_id?: string | null;
}

interface SupportChat {
  id: string;
  job_id_short: string;
  user_name: string;
  driver_name: string;
  subject: string;
  status: string;
  created_at: string;
  last_message_at: string;
  last_message_preview: string;
  unread_admin: number;
  resolved_at?: string | null;
  resolved_by_type?: string | null;
}

type MainTab = 'disputes' | 'support' | 'resolved';
type ResolvedSub = 'disputes' | 'support';

export default function AdminDisputesScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [mainTab, setMainTab] = useState<MainTab>('disputes');
  const [resolvedSub, setResolvedSub] = useState<ResolvedSub>('disputes');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [openDisputes, setOpenDisputes] = useState<Dispute[]>([]);
  const [activeChats, setActiveChats] = useState<SupportChat[]>([]);
  const [resolvedDisputes, setResolvedDisputes] = useState<Dispute[]>([]);
  const [resolvedChats, setResolvedChats] = useState<SupportChat[]>([]);
  const [photoViewer, setPhotoViewer] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [od, ad, rd, rc] = await Promise.all([
        adminAPI.getDisputes('open'),
        adminAPI.getSupportChats('active'),
        adminAPI.getDisputes('resolved'),
        adminAPI.getSupportChats('resolved'),
      ]);
      setOpenDisputes(od.data);
      setActiveChats(ad.data);
      setResolvedDisputes(rd.data);
      setResolvedChats(rc.data);
    } catch (e) {
      console.warn('Failed to load admin tabs', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { loadAll(); }, [loadAll]));

  useEffect(() => {
    const id = setInterval(loadAll, 5000);
    return () => clearInterval(id);
  }, [loadAll]);

  const onRefresh = () => {
    setRefreshing(true);
    loadAll();
  };

  const openSupportChat = (chatId: string) => {
    router.push({ pathname: '/support-chat', params: { chatId } });
  };

  const goToLinkedChat = (d: Dispute) => {
    if (d.chat_id) openSupportChat(d.chat_id);
    else Alert.alert('No chat linked', 'This dispute does not have a linked support chat.');
  };

  const renderDisputeCard = (d: Dispute) => {
    const isOpen = d.status === 'open';
    return (
      <View key={d.id} style={styles.card}>
        <View style={styles.cardHeader}>
          <View>
            <Text style={styles.label}>Job ID</Text>
            <Text style={styles.id}>#{d.job_id_short}</Text>
          </View>
          <View style={[styles.badge, isOpen ? styles.badgeOpen : styles.badgeResolved]}>
            <Text style={[styles.badgeText, isOpen ? styles.badgeTextOpen : styles.badgeTextResolved]}>
              {isOpen ? 'OPEN' : 'RESOLVED'}
            </Text>
          </View>
        </View>

        <View style={styles.row}>
          <Feather name={d.opened_by_type === 'driver' ? 'truck' : 'user'} size={14} color={COLORS.gray} />
          <Text style={styles.rowText}>{d.opened_by_name} ({d.opened_by_type})</Text>
        </View>
        <View style={styles.row}>
          <Feather name="clock" size={14} color={COLORS.gray} />
          <Text style={styles.rowText}>{formatLocalDateTime(d.created_at)}</Text>
        </View>

        <View style={styles.descBox}>
          <Text style={styles.descLabel}>Issue</Text>
          <Text style={styles.descText}>{d.description}</Text>
        </View>

        {d.photos?.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
            {d.photos.map((u, i) => (
              <TouchableOpacity key={i} onPress={() => setPhotoViewer(u)} style={styles.photoThumb}>
                <Image source={{ uri: u }} style={styles.photoThumbImg} />
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        {!isOpen && d.resolution_notes && (
          <View style={styles.resolutionBox}>
            <Text style={styles.resolutionLabel}>Resolution</Text>
            <Text style={styles.resolutionText}>{d.resolution_notes}</Text>
            {d.resolved_at && <Text style={styles.metaText}>{formatLocalDateTime(d.resolved_at)}</Text>}
          </View>
        )}

        <TouchableOpacity style={styles.linkBtn} onPress={() => goToLinkedChat(d)}>
          <Feather name="message-circle" size={14} color={COLORS.primary} />
          <Text style={styles.linkBtnText}>{isOpen ? 'Open Support Chat' : 'View Chat (read-only)'}</Text>
        </TouchableOpacity>
      </View>
    );
  };

  const renderChatCard = (c: SupportChat) => {
    const isActive = c.status === 'active';
    return (
      <TouchableOpacity
        key={c.id}
        style={styles.card}
        onPress={() => openSupportChat(c.id)}
        activeOpacity={0.8}
      >
        <View style={styles.cardHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>{c.job_id_short ? 'Job' : 'Type'}</Text>
            <Text style={styles.id} numberOfLines={1}>
              {c.job_id_short ? `#${c.job_id_short} — ${c.subject || 'Support'}` : (c.subject || 'General Support')}
            </Text>
          </View>
          <View style={[styles.badge, isActive ? styles.badgeOpen : styles.badgeResolved]}>
            <Text style={[styles.badgeText, isActive ? styles.badgeTextOpen : styles.badgeTextResolved]}>
              {isActive ? 'ACTIVE' : 'RESOLVED'}
            </Text>
          </View>
        </View>
        <View style={styles.row}>
          <Feather name="users" size={14} color={COLORS.gray} />
          <Text style={styles.rowText}>{c.user_name} ↔ {c.driver_name}</Text>
        </View>
        <View style={styles.row}>
          <Feather name="message-square" size={14} color={COLORS.gray} />
          <Text style={styles.rowText} numberOfLines={1}>{c.last_message_preview}</Text>
        </View>
        <View style={[styles.row, { justifyContent: 'space-between' }]}>
          <Text style={styles.metaText}>{formatLocalDateTime(c.last_message_at)}</Text>
          {c.unread_admin > 0 && (
            <View style={styles.unreadBadge}>
              <Text style={styles.unreadBadgeText}>{c.unread_admin} new</Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  const renderTabContent = () => {
    if (mainTab === 'disputes') {
      if (openDisputes.length === 0) return <Empty title="No open disputes" />;
      return openDisputes.map(renderDisputeCard);
    }
    if (mainTab === 'support') {
      if (activeChats.length === 0) return <Empty title="No active support chats" />;
      return activeChats.map(renderChatCard);
    }
    // Resolved
    if (resolvedSub === 'disputes') {
      if (resolvedDisputes.length === 0) return <Empty title="No resolved disputes" />;
      return resolvedDisputes.map(renderDisputeCard);
    }
    if (resolvedChats.length === 0) return <Empty title="No resolved chats" />;
    return resolvedChats.map(renderChatCard);
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <Header title="Disputes & Support" showBack />

      {/* Main tabs */}
      <View style={styles.mainTabs}>
        <MainTabBtn label={`Disputes (${openDisputes.length})`} active={mainTab === 'disputes'} onPress={() => setMainTab('disputes')} />
        <MainTabBtn
          label={`Support (${activeChats.length})`}
          active={mainTab === 'support'}
          onPress={() => setMainTab('support')}
          badge={activeChats.reduce((acc, c) => acc + (c.unread_admin || 0), 0)}
        />
        <MainTabBtn label="Resolved" active={mainTab === 'resolved'} onPress={() => setMainTab('resolved')} />
      </View>

      {/* Sub-tabs for Resolved */}
      {mainTab === 'resolved' && (
        <View style={styles.subTabs}>
          <TouchableOpacity
            style={[styles.subTab, resolvedSub === 'disputes' && styles.subTabActive]}
            onPress={() => setResolvedSub('disputes')}
          >
            <Text style={[styles.subTabText, resolvedSub === 'disputes' && styles.subTabTextActive]}>
              Disputes ({resolvedDisputes.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.subTab, resolvedSub === 'support' && styles.subTabActive]}
            onPress={() => setResolvedSub('support')}
          >
            <Text style={[styles.subTabText, resolvedSub === 'support' && styles.subTabTextActive]}>
              Support ({resolvedChats.length})
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : (
        <KeyboardAwareScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
          keyboardShouldPersistTaps="handled"
          enableOnAndroid
          extraScrollHeight={20}
        >
          {renderTabContent()}
        </KeyboardAwareScrollView>
      )}

      {/* Photo viewer */}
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

const MainTabBtn: React.FC<{ label: string; active: boolean; onPress: () => void; badge?: number }> = ({ label, active, onPress, badge }) => (
  <TouchableOpacity style={[styles.mainTabBtn, active && styles.mainTabBtnActive]} onPress={onPress}>
    <Text style={[styles.mainTabText, active && styles.mainTabTextActive]}>{label}</Text>
    {badge ? <View style={styles.tabBadge}><Text style={styles.tabBadgeText}>{badge}</Text></View> : null}
  </TouchableOpacity>
);

const Empty: React.FC<{ title: string }> = ({ title }) => (
  <View style={styles.empty}>
    <Feather name="inbox" size={56} color={COLORS.lightGray} />
    <Text style={styles.emptyTitle}>{title}</Text>
  </View>
);

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  mainTabs: { flexDirection: 'row', backgroundColor: COLORS.white, paddingHorizontal: 8, paddingVertical: 8, gap: 6, borderBottomWidth: 1, borderBottomColor: COLORS.lightGray },
  mainTabBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10, borderRadius: SIZES.radius, backgroundColor: COLORS.background, gap: 6 },
  mainTabBtnActive: { backgroundColor: COLORS.primary },
  mainTabText: { fontSize: 12, color: COLORS.darkGray, fontWeight: '700' },
  mainTabTextActive: { color: COLORS.white },
  tabBadge: { backgroundColor: COLORS.danger, borderRadius: 9, paddingHorizontal: 5, minWidth: 18, alignItems: 'center' },
  tabBadgeText: { color: COLORS.white, fontSize: 10, fontWeight: '700' },
  subTabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: COLORS.white, borderBottomWidth: 1, borderBottomColor: COLORS.lightGray },
  subTab: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, backgroundColor: COLORS.background },
  subTabActive: { backgroundColor: COLORS.primary + '15' },
  subTabText: { fontSize: 12, color: COLORS.darkGray, fontWeight: '600' },
  subTabTextActive: { color: COLORS.primary, fontWeight: '700' },
  scroll: { flex: 1 },
  content: { padding: 16 },
  empty: { alignItems: 'center', paddingVertical: 80 },
  emptyTitle: { marginTop: 12, fontSize: 16, fontWeight: '600', color: COLORS.darkGray },
  card: { backgroundColor: COLORS.white, borderRadius: SIZES.radius, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: COLORS.lightGray },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: COLORS.lightGray, gap: 8 },
  label: { fontSize: 10, color: COLORS.gray, textTransform: 'uppercase', fontWeight: '600' },
  id: { fontSize: 15, fontWeight: '700', color: COLORS.black, marginTop: 2 },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  badgeOpen: { backgroundColor: COLORS.warning + '20' },
  badgeResolved: { backgroundColor: COLORS.gray + '20' },
  badgeText: { fontSize: 10, fontWeight: '800' },
  badgeTextOpen: { color: COLORS.warning },
  badgeTextResolved: { color: COLORS.darkGray },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 3 },
  rowText: { flex: 1, fontSize: 13, color: COLORS.darkGray },
  descBox: { marginTop: 10, padding: 10, backgroundColor: COLORS.background, borderRadius: 8 },
  descLabel: { fontSize: 11, color: COLORS.gray, fontWeight: '700', marginBottom: 4, textTransform: 'uppercase' },
  descText: { fontSize: 13, color: COLORS.black, lineHeight: 19 },
  photoThumb: { width: 70, height: 70, borderRadius: 8, overflow: 'hidden', marginRight: 8 },
  photoThumbImg: { width: '100%', height: '100%' },
  resolutionBox: { marginTop: 10, padding: 10, backgroundColor: COLORS.primary + '10', borderRadius: 8, borderLeftWidth: 3, borderLeftColor: COLORS.primary },
  resolutionLabel: { fontSize: 11, color: COLORS.primary, fontWeight: '700', marginBottom: 4, textTransform: 'uppercase' },
  resolutionText: { fontSize: 13, color: COLORS.black, lineHeight: 19 },
  metaText: { fontSize: 11, color: COLORS.gray, marginTop: 4 },
  linkBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 10, paddingVertical: 10, borderRadius: SIZES.radius, borderWidth: 1, borderColor: COLORS.primary + '40', gap: 6 },
  linkBtnText: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
  unreadBadge: { backgroundColor: COLORS.danger, borderRadius: 9, paddingHorizontal: 6, paddingVertical: 2 },
  unreadBadgeText: { color: COLORS.white, fontSize: 10, fontWeight: '700' },
  photoViewerOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center', alignItems: 'center' },
  photoViewerClose: { position: 'absolute', top: 50, right: 20, zIndex: 10, padding: 8 },
  photoViewerImg: { width: '100%', height: '90%' },
});
