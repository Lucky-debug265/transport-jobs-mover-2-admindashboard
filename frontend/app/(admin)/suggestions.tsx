import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, RefreshControl, TouchableOpacity, Alert, TextInput, Modal } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { Button } from '../../src/components/Button';
import { adminAPI } from '../../src/services/api';
import { SkeletonList } from '../../src/components/Skeleton';

export default function AdminSuggestionsScreen() {
  const insets = useSafeAreaInsets();
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedSuggestion, setSelectedSuggestion] = useState<any>(null);
  const [responseText, setResponseText] = useState('');
  const [responding, setResponding] = useState(false);

  const loadSuggestions = async () => {
    try {
      const response = await adminAPI.getSuggestions();
      setSuggestions(response.data);
    } catch (error) {
      console.error('Error loading suggestions:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadSuggestions();
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    loadSuggestions();
  };

  const handleRespond = async () => {
    if (!responseText.trim()) {
      Alert.alert('Error', 'Please enter a response');
      return;
    }

    setResponding(true);
    try {
      await adminAPI.respondSuggestion(selectedSuggestion.id, responseText);
      Alert.alert('Success', 'Response sent to user');
      setSelectedSuggestion(null);
      setResponseText('');
      loadSuggestions();
    } catch (error) {
      Alert.alert('Error', 'Failed to send response');
    } finally {
      setResponding(false);
    }
  };

  return (
    <View style={styles.container}>
      <Header title="Suggestions" showBack />
      
      <KeyboardAwareScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
        keyboardShouldPersistTaps="handled"
        enableOnAndroid
        extraScrollHeight={20}
      >
        {loading ? (
          <SkeletonList count={4} />
        ) : (
          <>
        <Text style={styles.countText}>{suggestions.length} suggestions/complaints</Text>
        
        {suggestions.map((suggestion, index) => (
          <View key={index} style={styles.suggestionCard}>
            <View style={styles.suggestionHeader}>
              <View style={[
                styles.typeIcon,
                { backgroundColor: suggestion.suggestion_type === 'complaint' ? COLORS.danger + '20' : COLORS.primary + '20' }
              ]}>
                <Feather
                  name={suggestion.suggestion_type === 'complaint' ? 'alert-circle' : 'message-circle'}
                  size={20}
                  color={suggestion.suggestion_type === 'complaint' ? COLORS.danger : COLORS.primary}
                />
              </View>
              <View style={styles.suggestionInfo}>
                <Text style={styles.userName}>{suggestion.user_name}</Text>
                <View style={styles.metaRow}>
                  <Text style={styles.userType}>{suggestion.user_type}</Text>
                  <Text style={styles.typeBadge}>
                    {suggestion.suggestion_type === 'complaint' ? 'Complaint' : 'Suggestion'}
                  </Text>
                </View>
              </View>
              <View style={[
                styles.statusBadge,
                { backgroundColor: suggestion.status === 'responded' ? COLORS.primary : COLORS.warning }
              ]}>
                <Text style={styles.statusText}>
                  {suggestion.status === 'responded' ? 'Responded' : 'Pending'}
                </Text>
              </View>
            </View>

            <View style={styles.messageContainer}>
              <Text style={styles.messageText}>{suggestion.message}</Text>
            </View>

            {suggestion.admin_response && (
              <View style={styles.responseContainer}>
                <Text style={styles.responseLabel}>Admin Response:</Text>
                <Text style={styles.responseText}>{suggestion.admin_response}</Text>
              </View>
            )}

            {suggestion.status !== 'responded' && (
              <TouchableOpacity
                style={styles.respondButton}
                onPress={() => setSelectedSuggestion(suggestion)}
              >
                <Feather name="message-square" size={16} color={COLORS.primary} />
                <Text style={styles.respondButtonText}>Respond</Text>
              </TouchableOpacity>
            )}
          </View>
        ))}

        {suggestions.length === 0 && !loading && (
          <View style={styles.emptyState}>
            <Feather name="message-square" size={48} color={COLORS.lightGray} />
            <Text style={styles.emptyText}>No suggestions yet</Text>
          </View>
        )}
          </>
        )}
      </KeyboardAwareScrollView>

      {/* Response Modal */}
      <Modal visible={!!selectedSuggestion} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { paddingBottom: insets.bottom + 20 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Respond to {selectedSuggestion?.user_name}</Text>
              <TouchableOpacity onPress={() => setSelectedSuggestion(null)}>
                <Feather name="x" size={24} color={COLORS.black} />
              </TouchableOpacity>
            </View>

            <View style={styles.originalMessage}>
              <Text style={styles.originalLabel}>Original Message:</Text>
              <Text style={styles.originalText}>{selectedSuggestion?.message}</Text>
            </View>

            <TextInput
              style={styles.responseInput}
              placeholder="Type your response..."
              value={responseText}
              onChangeText={setResponseText}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
            />

            <Button
              title="Send Response"
              onPress={handleRespond}
              loading={responding}
            />
          </View>
        </View>
      </Modal>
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
  countText: {
    fontSize: 14,
    color: COLORS.gray,
    marginBottom: 16,
  },
  suggestionCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 12,
  },
  suggestionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  typeIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionInfo: {
    flex: 1,
    marginLeft: 12,
  },
  userName: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  userType: {
    fontSize: 12,
    color: COLORS.gray,
    textTransform: 'capitalize',
  },
  typeBadge: {
    fontSize: 12,
    color: COLORS.gray,
    backgroundColor: COLORS.background,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusText: {
    fontSize: 11,
    color: COLORS.white,
    fontWeight: '600',
  },
  messageContainer: {
    backgroundColor: COLORS.background,
    padding: 12,
    borderRadius: SIZES.radius,
    marginBottom: 12,
  },
  messageText: {
    fontSize: 14,
    color: COLORS.darkGray,
    lineHeight: 22,
  },
  responseContainer: {
    backgroundColor: COLORS.primaryLight + '20',
    padding: 12,
    borderRadius: SIZES.radius,
    marginBottom: 12,
  },
  responseLabel: {
    fontSize: 12,
    color: COLORS.primary,
    fontWeight: '600',
    marginBottom: 4,
  },
  responseText: {
    fontSize: 14,
    color: COLORS.darkGray,
  },
  respondButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    borderRadius: SIZES.radius,
    backgroundColor: COLORS.primaryLight + '30',
  },
  respondButtonText: {
    color: COLORS.primary,
    fontWeight: '600',
  },
  emptyState: {
    alignItems: 'center',
    padding: 48,
  },
  emptyText: {
    marginTop: 12,
    fontSize: 14,
    color: COLORS.gray,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.black,
  },
  originalMessage: {
    backgroundColor: COLORS.background,
    padding: 12,
    borderRadius: SIZES.radius,
    marginBottom: 16,
  },
  originalLabel: {
    fontSize: 12,
    color: COLORS.gray,
    marginBottom: 4,
  },
  originalText: {
    fontSize: 14,
    color: COLORS.darkGray,
  },
  responseInput: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius,
    padding: 16,
    fontSize: 15,
    marginBottom: 16,
    minHeight: 120,
  },
});
