import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  TextInput,
  Alert,
  ActivityIndicator,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { SupportChatsList } from '../../src/components/SupportChatsList';
import { supportAPI } from '../../src/services/api';

export default function HelpFeedbackScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [modalVisible, setModalVisible] = useState(false);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const handleStartChat = async () => {
    if (!message.trim()) {
      Alert.alert('Message required', 'Please write a short message so admin knows how to help.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await supportAPI.startChat(subject.trim() || undefined, message.trim());
      const chatId = res?.data?.id;
      setModalVisible(false);
      setSubject('');
      setMessage('');
      setRefreshKey((k) => k + 1);
      if (chatId) {
        router.push({ pathname: '/support-chat', params: { chatId } });
      }
    } catch (err: any) {
      Alert.alert('Could not start chat', err?.response?.data?.detail || 'Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      <Header title="Help & Feedback" showBack />

      <KeyboardAwareScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
        keyboardShouldPersistTaps="handled"
        enableOnAndroid
        extraScrollHeight={20}
      >
        <View style={styles.introCard}>
          <View style={styles.iconCircle}>
            <Feather name="message-square" size={22} color={COLORS.primary} />
          </View>
          <Text style={styles.introTitle}>Chat with Mover Admin</Text>
          <Text style={styles.introSubtitle}>
            {'Start a new chat anytime, or open a job-specific dispute via "Report a Problem" on any job\'s details page. All threads are linked to the admin\'s support dashboard.'}
          </Text>

          <TouchableOpacity
            style={styles.startBtn}
            onPress={() => setModalVisible(true)}
            activeOpacity={0.85}
          >
            <Feather name="plus-circle" size={18} color={COLORS.white} />
            <Text style={styles.startBtnText}>Start Chat</Text>
          </TouchableOpacity>
        </View>

        <SupportChatsList key={refreshKey} myType="user" />
      </KeyboardAwareScrollView>

      {/* Start Chat Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent onRequestClose={() => setModalVisible(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalCard, { paddingBottom: insets.bottom + 16 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Start a Chat with Admin</Text>
              <TouchableOpacity onPress={() => setModalVisible(false)} hitSlop={10}>
                <Feather name="x" size={22} color={COLORS.black} />
              </TouchableOpacity>
            </View>

            <Text style={styles.fieldLabel}>Subject (optional)</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Account question, App issue..."
              value={subject}
              onChangeText={setSubject}
              maxLength={80}
            />

            <Text style={styles.fieldLabel}>Your Message</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder="How can admin help you?"
              value={message}
              onChangeText={setMessage}
              multiline
              numberOfLines={5}
              textAlignVertical="top"
            />

            <TouchableOpacity
              style={[styles.submitBtn, submitting && { opacity: 0.6 }]}
              onPress={handleStartChat}
              disabled={submitting}
              activeOpacity={0.85}
            >
              {submitting ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <>
                  <Feather name="send" size={18} color={COLORS.white} />
                  <Text style={styles.submitBtnText}>Start Chat</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { flex: 1 },
  scrollContent: { padding: 16 },
  introCard: { backgroundColor: COLORS.white, borderRadius: SIZES.radiusLg, padding: 18, marginBottom: 16, alignItems: 'center' },
  iconCircle: { width: 56, height: 56, borderRadius: 28, backgroundColor: COLORS.primary + '15', alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  introTitle: { fontSize: 16, fontWeight: '700', color: COLORS.black, marginBottom: 6 },
  introSubtitle: { fontSize: 13, color: COLORS.gray, textAlign: 'center', lineHeight: 19, paddingHorizontal: 8, marginBottom: 14 },
  startBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: SIZES.radius,
    alignSelf: 'stretch',
  },
  startBtnText: { color: COLORS.white, fontSize: 15, fontWeight: '700' },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: COLORS.white, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontSize: 17, fontWeight: '700', color: COLORS.black },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: COLORS.gray, marginBottom: 6, letterSpacing: 0.5 },
  input: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: COLORS.black,
    marginBottom: 14,
  },
  textArea: { minHeight: 110 },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    borderRadius: SIZES.radius,
    marginTop: 4,
  },
  submitBtnText: { color: COLORS.white, fontSize: 15, fontWeight: '700' },
});
