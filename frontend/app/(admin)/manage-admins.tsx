import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, TouchableOpacity, Alert, Modal } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { Button } from '../../src/components/Button';
import { Input } from '../../src/components/Input';
import { Dropdown } from '../../src/components/Dropdown';
import { adminAPI } from '../../src/services/api';

const ROLES = [
  { label: 'Support Admin', value: 'support' },
  { label: 'Finance Admin', value: 'finance' },
  { label: 'Full Access Admin', value: 'full_access' },
];

export default function ManageAdminsScreen() {
  const insets = useSafeAreaInsets();
  const [admins, setAdmins] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newAdmin, setNewAdmin] = useState({ email: '', password: '', role: '' });
  const [creating, setCreating] = useState(false);

  const loadAdmins = async () => {
    try {
      const response = await adminAPI.getAdmins();
      setAdmins(response.data);
    } catch (error) {
      console.error('Error loading admins:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadAdmins();
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    loadAdmins();
  };

  const handleCreateAdmin = async () => {
    if (!newAdmin.email || !newAdmin.password || !newAdmin.role) {
      Alert.alert('Error', 'Please fill in all fields');
      return;
    }

    setCreating(true);
    try {
      await adminAPI.createAdmin(newAdmin);
      Alert.alert('Success', 'Admin created successfully');
      setShowAddModal(false);
      setNewAdmin({ email: '', password: '', role: '' });
      loadAdmins();
    } catch (error: any) {
      Alert.alert('Error', error.response?.data?.detail || 'Failed to create admin');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteAdmin = async (id: string) => {
    Alert.alert('Delete Admin', 'Are you sure you want to delete this admin?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await adminAPI.deleteAdmin(id);
            loadAdmins();
          } catch (error) {
            Alert.alert('Error', 'Failed to delete admin');
          }
        },
      },
    ]);
  };

  const getRoleLabel = (role: string) => {
    return ROLES.find(r => r.value === role)?.label || role;
  };

  const getRoleColor = (role: string) => {
    switch (role) {
      case 'full_access': return COLORS.primary;
      case 'finance': return COLORS.info;
      case 'support': return COLORS.warning;
      default: return COLORS.gray;
    }
  };

  return (
    <View style={styles.container}>
      <Header title="Manage Admins" showBack />
      
      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 100 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
      >
        <Text style={styles.countText}>{admins.length} admins</Text>
        
        {admins.map((admin, index) => (
          <View key={index} style={styles.adminCard}>
            <View style={styles.adminIcon}>
              <Feather name="shield" size={24} color={getRoleColor(admin.role)} />
            </View>
            <View style={styles.adminInfo}>
              <Text style={styles.adminEmail}>{admin.email}</Text>
              <View style={[styles.roleBadge, { backgroundColor: getRoleColor(admin.role) + '20' }]}>
                <Text style={[styles.roleText, { color: getRoleColor(admin.role) }]}>
                  {getRoleLabel(admin.role)}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              style={styles.deleteButton}
              onPress={() => handleDeleteAdmin(admin.id)}
            >
              <Feather name="trash-2" size={18} color={COLORS.danger} />
            </TouchableOpacity>
          </View>
        ))}
      </ScrollView>

      {/* Add Button */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <Button
          title="Add New Admin"
          onPress={() => setShowAddModal(true)}
          icon={<Feather name="plus" size={20} color={COLORS.white} />}
        />
      </View>

      {/* Add Modal */}
      <Modal visible={showAddModal} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { paddingBottom: insets.bottom + 20 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add New Admin</Text>
              <TouchableOpacity onPress={() => setShowAddModal(false)}>
                <Feather name="x" size={24} color={COLORS.black} />
              </TouchableOpacity>
            </View>

            <Input
              label="Email"
              placeholder="Enter admin email"
              value={newAdmin.email}
              onChangeText={(text) => setNewAdmin({ ...newAdmin, email: text })}
              keyboardType="email-address"
              autoCapitalize="none"
            />

            <Input
              label="Password"
              placeholder="Create a password"
              value={newAdmin.password}
              onChangeText={(text) => setNewAdmin({ ...newAdmin, password: text })}
              isPassword
            />

            <Dropdown
              label="Role"
              placeholder="Select admin role"
              value={newAdmin.role}
              options={ROLES}
              onSelect={(value) => setNewAdmin({ ...newAdmin, role: value })}
            />

            <Button
              title="Create Admin"
              onPress={handleCreateAdmin}
              loading={creating}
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
  adminCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radius,
    padding: 16,
    marginBottom: 8,
  },
  adminIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  adminInfo: {
    flex: 1,
    marginLeft: 12,
  },
  adminEmail: {
    fontSize: 15,
    fontWeight: '500',
    color: COLORS.black,
  },
  roleBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    marginTop: 4,
  },
  roleText: {
    fontSize: 12,
    fontWeight: '600',
  },
  deleteButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.danger + '20',
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    padding: 16,
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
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
});
