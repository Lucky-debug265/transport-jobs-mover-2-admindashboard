import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { COLORS, SIZES } from '../constants/theme';
import { supportAPI } from '../services/api';

interface Chat {
  id: string;
  job_id_short: string;
  subject: string;
  status: string;
  last_message_at: string;
  last_message_preview: string;
  unread_user: number;
  unread_driver: number;
}

interface Props {
  myType: 'user' | 'driver';
}

export const SupportChatsList: React.FC<Props> = ({ myType }) => {
  const router = useRouter();
  const [activeChats, setActiveChats] = useState<Chat[]>([]);
  const [resolvedChats, setResolvedChats] = useState<Chat[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'active' | 'resolved'>('active');

  const load = useCallback(async () => {
    try {
      const [a, r] = await Promise.all([
        supportAPI.myChats('active'),
        supportAPI.myChats('resolved'),
      ]);
      setActiveChats(a.data);
      setResolvedChats(r.data);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  useEffect(() => {
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [load]);

  const data = tab === 'active' ? activeChats : resolvedChats;
  const unreadField = myType === 'user' ? 'unread_user' : 'unread_driver';

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.cardTitle}>My Support Chats</Text>
      </View>
      <View style={styles.tabs}>
        <TouchableOpacity
          style={[styles.tab, tab === 'active' && styles.tabActive]}
          onPress={() => setTab('active')}
        >
          <Text style={[styles.tabText, tab === 'active' && styles.tabTextActive]}>
            Active ({activeChats.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, tab === 'resolved' && styles.tabActive]}
          onPress={() => setTab('resolved')}
        >
          <Text style={[styles.tabText, tab === 'resolved' && styles.tabTextActive]}>
            Resolved ({resolvedChats.length})
          </Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 16 }} />
      ) : data.length === 0 ? (
        <View style={styles.empty}>
          <Feather name="message-square" size={28} color={COLORS.lightGray} />
          <Text style={styles.emptyText}>
            {tab === 'active' ? 'No active chats. Open a dispute from a job to start one.' : 'No resolved chats yet.'}
          </Text>
        </View>
      ) : (
        data.map(c => {
          const unread = (c as any)[unreadField] || 0;
          return (
            <TouchableOpacity
              key={c.id}
              style={styles.chatRow}
              onPress={() => router.push({ pathname: '/support-chat', params: { chatId: c.id } })}
              activeOpacity={0.7}
            >
              <View style={styles.chatRowIcon}>
                <Feather name="message-circle" size={20} color={COLORS.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.chatRowHeader}>
                  <Text style={styles.chatRowTitle} numberOfLines={1}>
                    {c.subject || `Job #${c.job_id_short}`}
                  </Text>
                  {unread > 0 && (
                    <View style={styles.unreadBadge}>
                      <Text style={styles.unreadBadgeText}>{unread}</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.chatRowPreview} numberOfLines={1}>
                  {c.last_message_preview}
                </Text>
                <Text style={styles.chatRowMeta}>
                  {c.job_id_short ? `Job #${c.job_id_short} · ` : 'General Support · '}{new Date(c.last_message_at).toLocaleString()}
                </Text>
              </View>
              <Feather name="chevron-right" size={20} color={COLORS.gray} />
            </TouchableOpacity>
          );
        })
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: { backgroundColor: COLORS.white, borderRadius: SIZES.radiusLg, padding: 16, marginBottom: 16 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { fontSize: 16, fontWeight: '700', color: COLORS.black, marginBottom: 10 },
  tabs: { flexDirection: 'row', backgroundColor: COLORS.background, borderRadius: SIZES.radius, padding: 4, marginBottom: 12 },
  tab: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: SIZES.radius - 4 },
  tabActive: { backgroundColor: COLORS.white },
  tabText: { fontSize: 13, color: COLORS.gray, fontWeight: '500' },
  tabTextActive: { color: COLORS.primary, fontWeight: '700' },
  empty: { alignItems: 'center', paddingVertical: 24 },
  emptyText: { marginTop: 8, fontSize: 12, color: COLORS.gray, textAlign: 'center', paddingHorizontal: 20 },
  chatRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderTopWidth: 1, borderTopColor: COLORS.lightGray, gap: 12 },
  chatRowIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.primary + '12', alignItems: 'center', justifyContent: 'center' },
  chatRowHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  chatRowTitle: { flex: 1, fontSize: 14, fontWeight: '700', color: COLORS.black },
  unreadBadge: { backgroundColor: COLORS.danger, borderRadius: 10, paddingHorizontal: 6, paddingVertical: 1, minWidth: 20, alignItems: 'center' },
  unreadBadgeText: { color: COLORS.white, fontSize: 11, fontWeight: '700' },
  chatRowPreview: { fontSize: 12, color: COLORS.darkGray, marginTop: 2 },
  chatRowMeta: { fontSize: 11, color: COLORS.gray, marginTop: 2 },
});
