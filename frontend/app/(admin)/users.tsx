import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Linking,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { adminAPI, dataAPI } from '../../src/services/api';

export default function AdminUsersScreen() {
  const insets = useSafeAreaInsets();
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedCountry, setSelectedCountry] = useState('');
  const [selectedProvince, setSelectedProvince] = useState('');
  const [countries, setCountries] = useState<string[]>([]);
  const [provinces, setProvinces] = useState<string[]>([]);
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const [showProvincePicker, setShowProvincePicker] = useState(false);

  const loadCountries = async () => {
    try {
      const response = await dataAPI.getCountries();
      setCountries(response.data.countries || []);
    } catch (error) {
      console.error('Failed to load countries', error);
    }
  };

  const loadProvinces = async (country: string) => {
    if (!country) {
      setProvinces([]);
      return;
    }
    try {
      const response = await dataAPI.getCountries();
      const provs = response.data.provinces?.[country] || [];
      setProvinces(provs);
    } catch (error) {
      console.error('Failed to load provinces', error);
    }
  };

  const loadUsers = useCallback(async () => {
    try {
      const params: any = {};
      if (selectedCountry) params.country = selectedCountry;
      if (selectedProvince) params.province = selectedProvince;
      if (search.trim()) params.search = search.trim();
      const response = await adminAPI.getUsers(params);
      setUsers(response.data);
    } catch (error) {
      console.error('Failed to load users', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedCountry, selectedProvince, search]);

  useEffect(() => {
    loadCountries();
    loadUsers();
  }, []);

  useEffect(() => {
    loadUsers();
  }, [selectedCountry, selectedProvince]);

  useEffect(() => {
    loadProvinces(selectedCountry);
    setSelectedProvince('');
  }, [selectedCountry]);

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      loadUsers();
    }, 400);
    return () => clearTimeout(timer);
  }, [search]);

  const onRefresh = () => {
    setRefreshing(true);
    loadUsers();
  };

  const clearFilters = () => {
    setSearch('');
    setSelectedCountry('');
    setSelectedProvince('');
  };

  const renderUser = ({ item }: { item: any }) => (
    <View style={styles.userCard}>
      <View style={styles.userHeader}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>
            {(item.full_name?.[0] || '').toUpperCase()}{(item.surname?.[0] || '').toUpperCase()}
          </Text>
        </View>
        <View style={styles.userInfo}>
          <Text style={styles.userName}>{item.full_name} {item.surname}</Text>
          <Text style={styles.userEmail}>{item.email}</Text>
        </View>
      </View>

      <View style={styles.detailsGrid}>
        {/* Phone */}
        <View style={styles.detailRow}>
          <Feather name="phone" size={14} color={COLORS.gray} />
          {item.phone ? (
            <TouchableOpacity onPress={() => Linking.openURL(`tel:${item.phone}`)}>
              <Text style={[styles.detailText, { color: COLORS.primary }]}>{item.phone}</Text>
            </TouchableOpacity>
          ) : (
            <Text style={[styles.detailText, { color: COLORS.lightGray }]}>No phone</Text>
          )}
        </View>

        {/* Location */}
        <View style={styles.detailRow}>
          <Feather name="map-pin" size={14} color={COLORS.gray} />
          <Text style={styles.detailText}>{item.province}, {item.country}</Text>
        </View>

        {/* Address */}
        <View style={styles.detailRow}>
          <Feather name="home" size={14} color={COLORS.gray} />
          <Text style={styles.detailText} numberOfLines={1}>{item.physical_address || 'No address'}</Text>
        </View>

        {/* Currency */}
        <View style={styles.detailRow}>
          <Feather name="dollar-sign" size={14} color={COLORS.gray} />
          <Text style={styles.detailText}>{item.currency_symbol} {item.currency}</Text>
        </View>
      </View>
    </View>
  );

  const hasFilters = search || selectedCountry || selectedProvince;

  return (
    <View style={styles.container}>
      <Header title="Total Users" showBack />

      {/* Search Bar */}
      <View style={styles.searchSection}>
        <View style={styles.searchBar}>
          <Feather name="search" size={18} color={COLORS.gray} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search by name, email, or phone..."
            placeholderTextColor={COLORS.gray}
            value={search}
            onChangeText={setSearch}
          />
          {search ? (
            <TouchableOpacity onPress={() => setSearch('')}>
              <Feather name="x" size={18} color={COLORS.gray} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Filter Row */}
        <View style={styles.filterRow}>
          {/* Country Filter */}
          <TouchableOpacity
            style={[styles.filterBtn, selectedCountry && styles.filterBtnActive]}
            onPress={() => { setShowCountryPicker(!showCountryPicker); setShowProvincePicker(false); }}
          >
            <Feather name="globe" size={14} color={selectedCountry ? COLORS.white : COLORS.gray} />
            <Text style={[styles.filterBtnText, selectedCountry && styles.filterBtnTextActive]} numberOfLines={1}>
              {selectedCountry || 'Country'}
            </Text>
            <Feather name="chevron-down" size={14} color={selectedCountry ? COLORS.white : COLORS.gray} />
          </TouchableOpacity>

          {/* Province Filter */}
          <TouchableOpacity
            style={[styles.filterBtn, selectedProvince && styles.filterBtnActive]}
            onPress={() => { 
              if (!selectedCountry) return;
              setShowProvincePicker(!showProvincePicker); 
              setShowCountryPicker(false); 
            }}
          >
            <Feather name="map" size={14} color={selectedProvince ? COLORS.white : COLORS.gray} />
            <Text style={[styles.filterBtnText, selectedProvince && styles.filterBtnTextActive]} numberOfLines={1}>
              {selectedProvince || 'Province'}
            </Text>
            <Feather name="chevron-down" size={14} color={selectedProvince ? COLORS.white : COLORS.gray} />
          </TouchableOpacity>

          {/* Clear Filters */}
          {hasFilters ? (
            <TouchableOpacity style={styles.clearBtn} onPress={clearFilters}>
              <Feather name="x-circle" size={16} color={COLORS.danger} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Country Dropdown */}
        {showCountryPicker && (
          <View style={styles.dropdown}>
            <TouchableOpacity
              style={styles.dropdownItem}
              onPress={() => { setSelectedCountry(''); setShowCountryPicker(false); }}
            >
              <Text style={styles.dropdownItemText}>All Countries</Text>
            </TouchableOpacity>
            {countries.map((c) => (
              <TouchableOpacity
                key={c}
                style={[styles.dropdownItem, selectedCountry === c && styles.dropdownItemActive]}
                onPress={() => { setSelectedCountry(c); setShowCountryPicker(false); }}
              >
                <Text style={[styles.dropdownItemText, selectedCountry === c && styles.dropdownItemTextActive]}>{c}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Province Dropdown */}
        {showProvincePicker && provinces.length > 0 && (
          <View style={styles.dropdown}>
            <TouchableOpacity
              style={styles.dropdownItem}
              onPress={() => { setSelectedProvince(''); setShowProvincePicker(false); }}
            >
              <Text style={styles.dropdownItemText}>All Provinces</Text>
            </TouchableOpacity>
            {provinces.map((p) => (
              <TouchableOpacity
                key={p}
                style={[styles.dropdownItem, selectedProvince === p && styles.dropdownItemActive]}
                onPress={() => { setSelectedProvince(p); setShowProvincePicker(false); }}
              >
                <Text style={[styles.dropdownItemText, selectedProvince === p && styles.dropdownItemTextActive]}>{p}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>

      {/* Results count */}
      <View style={styles.resultsBar}>
        <Text style={styles.resultsText}>{users.length} user{users.length !== 1 ? 's' : ''} found</Text>
      </View>

      {/* Users List */}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : (
        <FlatList
          data={users}
          renderItem={renderUser}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 20 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} />}
          ListEmptyComponent={
            <View style={styles.center}>
              <Feather name="users" size={48} color={COLORS.lightGray} />
              <Text style={styles.emptyText}>No users found</Text>
              {hasFilters && (
                <TouchableOpacity style={styles.clearFiltersBtn} onPress={clearFilters}>
                  <Text style={styles.clearFiltersText}>Clear Filters</Text>
                </TouchableOpacity>
              )}
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  searchSection: {
    backgroundColor: COLORS.white,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.background,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 40,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: COLORS.black,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    gap: 8,
  },
  filterBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: COLORS.background,
    gap: 4,
  },
  filterBtnActive: {
    backgroundColor: COLORS.primary,
  },
  filterBtnText: {
    fontSize: 12,
    color: COLORS.gray,
    flex: 1,
  },
  filterBtnTextActive: {
    color: COLORS.white,
    fontWeight: '600',
  },
  clearBtn: {
    padding: 6,
  },
  dropdown: {
    marginTop: 4,
    backgroundColor: COLORS.white,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.lightGray,
    maxHeight: 200,
    overflow: 'scroll',
  },
  dropdownItem: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  dropdownItemActive: {
    backgroundColor: COLORS.primary + '15',
  },
  dropdownItemText: {
    fontSize: 14,
    color: COLORS.black,
  },
  dropdownItemTextActive: {
    color: COLORS.primary,
    fontWeight: '600',
  },
  resultsBar: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    backgroundColor: COLORS.background,
  },
  resultsText: {
    fontSize: 12,
    color: COLORS.gray,
  },
  userCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.lightGray,
  },
  userHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: COLORS.white,
    fontWeight: '700',
    fontSize: 16,
  },
  userInfo: {
    marginLeft: 12,
    flex: 1,
  },
  userName: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
  },
  userEmail: {
    fontSize: 13,
    color: COLORS.gray,
    marginTop: 2,
  },
  detailsGrid: {
    gap: 8,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  detailText: {
    fontSize: 13,
    color: COLORS.darkGray,
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 60,
  },
  emptyText: {
    fontSize: 16,
    color: COLORS.gray,
    marginTop: 12,
  },
  clearFiltersBtn: {
    marginTop: 12,
    paddingVertical: 8,
    paddingHorizontal: 20,
    borderRadius: 8,
    backgroundColor: COLORS.primary,
  },
  clearFiltersText: {
    color: COLORS.white,
    fontWeight: '600',
    fontSize: 14,
  },
});
