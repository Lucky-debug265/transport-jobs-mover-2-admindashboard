import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  TextInput,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { Button } from '../../src/components/Button';
import { SupportChatsList } from '../../src/components/SupportChatsList';
import { suggestionAPI } from '../../src/services/api';

export default function DriverSuggestionsScreen() {
  const insets = useSafeAreaInsets();
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    if (!message.trim()) {
      Alert.alert('Error', 'Please enter your message');
      return;
    }

    setLoading(true);
    try {
      await suggestionAPI.create(message, 'suggestion');
      Alert.alert('Success', 'Your message has been submitted. We will respond soon.');
      setMessage('');
    } catch (error) {
      Alert.alert('Error', 'Failed to submit. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Header title="Suggestion Box" showBack />
      
      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
      >
        {/* Contact Info */}
        <View style={styles.contactCard}>
          <Text style={styles.contactTitle}>Contact Support</Text>
          <TouchableOpacity style={styles.contactRow}>
            <Feather name="mail" size={20} color={COLORS.primary} />
            <Text style={styles.contactText}>moverinfo1@gmail.com</Text>
          </TouchableOpacity>
        </View>

        {/* Support Chats (auto-created when "Report a Problem" is submitted on a job) */}
        <SupportChatsList myType="driver" />

        {/* Form */}
        <View style={styles.formCard}>
          <Text style={styles.formTitle}>Share Your Thoughts</Text>
          <Text style={styles.formSubtitle}>
            Help us improve our platform with your valuable feedback
          </Text>
          
          <TextInput
            style={styles.textArea}
            placeholder="What would you like to share?"
            value={message}
            onChangeText={setMessage}
            multiline
            numberOfLines={6}
            textAlignVertical="top"
          />

          <Button
            title="Submit"
            onPress={handleSubmit}
            loading={loading}
            icon={<Feather name="send" size={20} color={COLORS.white} />}
          />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
  },
  contactCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 16,
  },
  contactTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 12,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  contactText: {
    fontSize: 15,
    color: COLORS.primary,
  },
  formCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
  },
  formTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 4,
  },
  formSubtitle: {
    fontSize: 14,
    color: COLORS.gray,
    marginBottom: 16,
  },
  textArea: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius,
    padding: 16,
    fontSize: 15,
    marginBottom: 16,
    minHeight: 120,
  },
});
