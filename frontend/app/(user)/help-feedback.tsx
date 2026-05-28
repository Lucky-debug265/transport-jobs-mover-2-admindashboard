import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { SupportChatsList } from '../../src/components/SupportChatsList';

export default function HelpFeedbackScreen() {
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.container}>
      <Header title="Help & Feedback" showBack />

      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
      >
        <View style={styles.introCard}>
          <View style={styles.iconCircle}>
            <Feather name="message-square" size={22} color={COLORS.primary} />
          </View>
          <Text style={styles.introTitle}>Chat with Mover Admin</Text>
          <Text style={styles.introSubtitle}>
            Open a dispute on any job's details page via "Report a Problem" — a chat thread will be created here, linked to the admin Disputes tab. Use it to resolve any disputes or complaints in real time.
          </Text>
        </View>

        <SupportChatsList myType="user" />
      </ScrollView>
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
  introSubtitle: { fontSize: 13, color: COLORS.gray, textAlign: 'center', lineHeight: 19, paddingHorizontal: 8 },
});
