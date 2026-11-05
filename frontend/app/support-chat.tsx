import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { COLORS, SIZES } from '../src/constants/theme';
import { Header } from '../src/components/Header';
import { supportAPI } from '../src/services/api';
import { subscribeToRoom } from '../src/services/socket';
import { useAuthStore } from '../src/store/authStore';
import { formatLocalTime } from '../src/utils/relativeTime';

interface Msg {
  id: string;
  sender_id: string;
  sender_type: string;
  sender_name: string;
  content: string;
  photos?: string[];
  created_at: string;
}

// Timestamp handling: backend stores naive UTC; the shared `formatLocalTime`
// helper appends Z so toLocaleTimeString renders in the device's actual
// time zone instead of mis-parsing it as local.

export default function SupportChatScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { chatId } = useLocalSearchParams<{ chatId: string }>();
  const { user } = useAuthStore();
  const myType = (user?.user_type || 'user') as 'user' | 'driver' | 'admin';
  const myId = user?.id;

  const [chat, setChat] = useState<any>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [resolving, setResolving] = useState(false);
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const pollRef = useRef<any>(null);

  const load = useCallback(async (scrollToEnd = false) => {
    if (!chatId) return;
    try {
      const res = await supportAPI.getChat(chatId as string);
      setChat(res.data);
      setMessages(res.data.messages || []);
      if (scrollToEnd) {
        setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
      }
    } catch (e) {
      console.warn('Failed to load chat', e);
    } finally {
      setLoading(false);
    }
  }, [chatId]);

  useEffect(() => {
    load(true);
    // Slow poll acts purely as a safety net (unread counters, chat status,
    // dropped WS frames). Real-time updates come via the WS subscription.
    pollRef.current = setInterval(() => load(false), 15000);

    // Real-time WS subscription for THIS chat room. Appends new messages
    // instantly without waiting for the next poll. If a message arrives
    // that's already in state (duplicate echo from our own send), skip.
    let unsubscribe: (() => void) | null = null;
    if (chatId) {
      unsubscribe = subscribeToRoom(
        `support:${chatId}`,
        (msg) => {
          if (msg?.type !== 'message' || !msg.data) return;
          const incoming = msg.data;
          setMessages(prev => {
            if (prev.some(m => m.id === incoming.id)) return prev;
            return [...prev, incoming];
          });
          setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
        },
        { useAdminToken: myType === 'admin' }
      );
    }

    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
      if (unsubscribe) unsubscribe();
    };
  }, [load, chatId, myType]);

  const send = async () => {
    const text = input.trim();
    if (!text || !chatId) return;
    setSending(true);
    setInput('');
    try {
      await supportAPI.sendMessage(chatId as string, text, []);
      await load(true);
    } catch (e: any) {
      Alert.alert('Error', e.response?.data?.detail || 'Failed to send');
      setInput(text);
    } finally {
      setSending(false);
    }
  };

  const resolve = () => {
    Alert.alert(
      'Resolve Chat',
      'Mark this support chat as resolved? This will close the chat (and any linked dispute) for everyone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Resolve',
          style: 'destructive',
          onPress: async () => {
            if (!chatId) return;
            setResolving(true);
            try {
              await supportAPI.resolveChat(chatId as string);
              Alert.alert('Resolved', 'The chat has been closed.');
              router.back();
            } catch (e: any) {
              Alert.alert('Error', e.response?.data?.detail || 'Failed to resolve');
            } finally {
              setResolving(false);
            }
          },
        },
      ]
    );
  };

  const isActive = chat?.status === 'active';

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={{ flex: 1, backgroundColor: COLORS.background }}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
    >
      <View style={[{ paddingTop: insets.top }, styles.container]}>
        <Header title={chat?.subject?.slice(0, 30) || 'Support Chat'} showBack />

        {/* Subheader / chat heading */}
        {chat && (() => {
          const hasJob = !!chat.job_id_short;
          // Friendly description of who the user is talking to.
          const heading = myType === 'admin'
            ? (hasJob
                ? `Dispute • Job #${chat.job_id_short}`
                : 'General Support Request')
            : (hasJob
                ? `Job Support • #${chat.job_id_short}`
                : 'Chat with Mover Support');
          const subline = myType === 'admin'
            ? `${chat.user_name || 'User'} ↔ ${chat.driver_name || 'Driver'}`
            : 'A Mover admin will reply as soon as possible.';
          const statusLabel = chat.status === 'active' ? 'Active' : 'Resolved';
          const statusColor = chat.status === 'active' ? COLORS.success : COLORS.gray;
          return (
            <View style={styles.subheader}>
              <View style={styles.subheaderIconWrap}>
                <Feather
                  name={myType === 'admin' ? 'shield' : 'message-circle'}
                  size={18}
                  color={COLORS.primary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.subheaderTitle} numberOfLines={1}>{heading}</Text>
                <Text style={styles.subheaderSub} numberOfLines={1}>{subline}</Text>
              </View>
              <View style={[styles.statusPill, { backgroundColor: statusColor + '20' }]}>
                <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
                <Text style={[styles.statusPillText, { color: statusColor }]}>{statusLabel}</Text>
              </View>
              {isActive && (
                <TouchableOpacity
                  style={styles.resolveBtn}
                  onPress={resolve}
                  disabled={resolving}
                  activeOpacity={0.7}
                >
                  <Feather name="check-circle" size={14} color={COLORS.white} />
                  <Text style={styles.resolveBtnText}>{resolving ? '…' : 'Resolve'}</Text>
                </TouchableOpacity>
              )}
            </View>
          );
        })()}

        {/* Messages */}
        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={COLORS.primary} />
          </View>
        ) : (
          <ScrollView
            ref={scrollRef}
            style={styles.messagesScroll}
            contentContainerStyle={styles.messagesContent}
            onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
          >
            {messages.map(m => {
              const isMine = m.sender_id === myId;
              const isSystem = m.sender_type === 'system';
              const isAdmin = m.sender_type === 'admin';
              const isUser = m.sender_type === 'user';
              const isDriver = m.sender_type === 'driver';
              if (isSystem) {
                return (
                  <View key={m.id} style={styles.systemMsg}>
                    <Text style={styles.systemMsgText}>{m.content}</Text>
                  </View>
                );
              }

              // Pick role label / colors so admin replies always stand out
              // to the user/driver, and admins can quickly distinguish user vs
              // driver messages.
              const roleMeta = isAdmin
                ? { label: 'MOVER ADMIN', color: COLORS.info, icon: 'shield' as const }
                : isUser
                  ? { label: 'USER', color: COLORS.secondary, icon: 'user' as const }
                  : isDriver
                    ? { label: 'DRIVER', color: COLORS.warning, icon: 'truck' as const }
                    : { label: '', color: COLORS.gray, icon: 'user' as const };

              return (
                <View key={m.id} style={[styles.msgRow, isMine && styles.msgRowMine]}>
                  <View
                    style={[
                      styles.msgBubble,
                      isMine
                        ? styles.msgBubbleMine
                        : isAdmin
                          ? styles.msgBubbleAdmin
                          : styles.msgBubblePeer,
                    ]}
                  >
                    {!isMine && (
                      <View style={styles.bubbleHeader}>
                        <View style={[styles.roleBadge, { backgroundColor: roleMeta.color }]}>
                          <Feather name={roleMeta.icon} size={9} color={COLORS.white} />
                          <Text style={styles.roleBadgeText}>{roleMeta.label}</Text>
                        </View>
                        <Text style={[styles.senderName, { color: roleMeta.color }]} numberOfLines={1}>
                          {m.sender_name}
                        </Text>
                      </View>
                    )}
                    <Text style={[styles.msgText, isMine && styles.msgTextMine]}>
                      {m.content}
                    </Text>
                    <Text style={[styles.msgTime, isMine && styles.msgTimeMine]}>
                      {formatLocalTime(m.created_at)}
                    </Text>
                  </View>
                </View>
              );
            })}
          </ScrollView>
        )}

        {/* Input or resolved banner */}
        {isActive ? (
          <View style={[styles.inputBar, { paddingBottom: insets.bottom || 8 }]}>
            <TextInput
              style={styles.input}
              placeholder="Type a message..."
              placeholderTextColor={COLORS.gray}
              value={input}
              onChangeText={setInput}
              multiline
              maxLength={1000}
              editable={!sending}
            />
            <TouchableOpacity
              style={[styles.sendBtn, (!input.trim() || sending) && { opacity: 0.5 }]}
              onPress={send}
              disabled={!input.trim() || sending}
            >
              <Feather name="send" size={18} color={COLORS.white} />
            </TouchableOpacity>
          </View>
        ) : (
          <View style={[styles.resolvedBanner, { paddingBottom: insets.bottom || 8 }]}>
            <Feather name="lock" size={16} color={COLORS.gray} />
            <Text style={styles.resolvedBannerText}>
              This chat has been resolved. Read-only.
            </Text>
          </View>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loadingContainer: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  subheader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
    gap: 10,
  },
  subheaderIconWrap: {
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: COLORS.primary + '18',
    alignItems: 'center', justifyContent: 'center',
  },
  subheaderTitle: { fontSize: 14, fontWeight: '700', color: COLORS.black },
  subheaderSub: { fontSize: 11, color: COLORS.gray, marginTop: 2 },
  statusPill: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusPillText: { fontSize: 10, fontWeight: '700', letterSpacing: 0.4 },
  resolveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primary,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    gap: 4,
  },
  resolveBtnText: { fontSize: 11, fontWeight: '700', color: COLORS.white },

  messagesScroll: { flex: 1 },
  messagesContent: { padding: 12, gap: 6 },
  systemMsg: { alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 6, backgroundColor: COLORS.lightGray, borderRadius: 12, marginVertical: 6 },
  systemMsgText: { fontSize: 11, color: COLORS.darkGray, fontStyle: 'italic' },

  msgRow: { flexDirection: 'row', marginVertical: 3 },
  msgRowMine: { justifyContent: 'flex-end' },
  msgBubble: { maxWidth: '82%', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14 },
  // Self — solid green, right-aligned.
  msgBubbleMine: { backgroundColor: COLORS.primary, borderTopRightRadius: 4 },
  // Messages FROM an admin (as viewed by user/driver, or by other admins):
  // soft lavender-blue tint. Clearly distinct from "peer" messages so
  // recipients can immediately identify official replies.
  msgBubbleAdmin: {
    backgroundColor: COLORS.info + '15',
    borderTopLeftRadius: 4,
    borderWidth: 1,
    borderColor: COLORS.info + '55',
  },
  // Messages from a user or driver (as viewed by any other party, including
  // admin): warm amber tint. Gives admins an at-a-glance visual difference
  // between customer/driver messages and their own admin replies.
  msgBubblePeer: {
    backgroundColor: COLORS.warning + '18',
    borderTopLeftRadius: 4,
    borderWidth: 1,
    borderColor: COLORS.warning + '55',
  },

  // Header inside each non-self bubble: role badge + sender name.
  bubbleHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    marginBottom: 4, flexWrap: 'wrap',
  },
  roleBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8,
  },
  roleBadgeText: {
    color: COLORS.white, fontSize: 9, fontWeight: '700', letterSpacing: 0.4,
  },
  senderName: { fontSize: 11, fontWeight: '700', flex: 1 },

  msgText: { fontSize: 14, color: COLORS.black, lineHeight: 19 },
  msgTextMine: { color: COLORS.white },
  msgTime: { fontSize: 10, color: COLORS.gray, marginTop: 4, alignSelf: 'flex-end' },
  msgTimeMine: { color: 'rgba(255,255,255,0.8)' },

  inputBar: { flexDirection: 'row', alignItems: 'flex-end', padding: 8, gap: 8, backgroundColor: COLORS.white, borderTopWidth: 1, borderTopColor: COLORS.lightGray },
  input: { flex: 1, backgroundColor: COLORS.background, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14, color: COLORS.black, maxHeight: 100 },
  sendBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  resolvedBanner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 16, backgroundColor: COLORS.lightGray + '60', borderTopWidth: 1, borderTopColor: COLORS.lightGray },
  resolvedBannerText: { fontSize: 12, color: COLORS.gray },
});
