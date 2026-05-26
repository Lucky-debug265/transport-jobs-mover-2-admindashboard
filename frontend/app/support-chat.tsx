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
import { useAuthStore } from '../src/store/authStore';

interface Msg {
  id: string;
  sender_id: string;
  sender_type: string;
  sender_name: string;
  content: string;
  photos?: string[];
  created_at: string;
}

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
  const scrollRef = useRef<ScrollView>(null);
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
    pollRef.current = setInterval(() => load(false), 3000);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [load]);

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

        {/* Subheader */}
        {chat && (
          <View style={styles.subheader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.subheaderTitle}>
                Job #{chat.job_id_short} · {chat.status === 'active' ? 'Active' : 'Resolved'}
              </Text>
              <Text style={styles.subheaderSub}>
                {chat.user_name} ↔ {chat.driver_name}
              </Text>
            </View>
            {isActive && (
              <TouchableOpacity
                style={styles.resolveBtn}
                onPress={resolve}
                disabled={resolving}
                activeOpacity={0.7}
              >
                <Feather name="check-circle" size={14} color={COLORS.white} />
                <Text style={styles.resolveBtnText}>{resolving ? '...' : 'Resolve'}</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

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
              if (isSystem) {
                return (
                  <View key={m.id} style={styles.systemMsg}>
                    <Text style={styles.systemMsgText}>{m.content}</Text>
                  </View>
                );
              }
              return (
                <View key={m.id} style={[styles.msgRow, isMine && styles.msgRowMine]}>
                  <View
                    style={[
                      styles.msgBubble,
                      isMine
                        ? styles.msgBubbleMine
                        : isAdmin
                          ? styles.msgBubbleAdmin
                          : styles.msgBubbleOther,
                    ]}
                  >
                    {!isMine && (
                      <Text
                        style={[
                          styles.senderName,
                          isAdmin && { color: COLORS.warning },
                        ]}
                      >
                        {m.sender_name}{' '}
                        {isAdmin && <Text style={styles.adminTag}>· Mover</Text>}
                      </Text>
                    )}
                    <Text style={[styles.msgText, isMine && styles.msgTextMine]}>
                      {m.content}
                    </Text>
                    <Text style={[styles.msgTime, isMine && styles.msgTimeMine]}>
                      {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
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
    gap: 12,
  },
  subheaderTitle: { fontSize: 14, fontWeight: '700', color: COLORS.black },
  subheaderSub: { fontSize: 12, color: COLORS.gray, marginTop: 2 },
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
  msgBubble: { maxWidth: '78%', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14 },
  msgBubbleMine: { backgroundColor: COLORS.primary, borderTopRightRadius: 4 },
  msgBubbleOther: { backgroundColor: COLORS.white, borderTopLeftRadius: 4, borderWidth: 1, borderColor: COLORS.lightGray },
  msgBubbleAdmin: { backgroundColor: COLORS.warning + '15', borderTopLeftRadius: 4, borderWidth: 1, borderColor: COLORS.warning + '40' },
  senderName: { fontSize: 11, fontWeight: '700', color: COLORS.darkGray, marginBottom: 2 },
  adminTag: { fontSize: 10, color: COLORS.warning, fontWeight: '600' },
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
