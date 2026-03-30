import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { COLORS, SIZES, JOB_STATUS_COLORS, JOB_STATUS_LABELS, ITEM_TYPES, getVehicleIcon, VEHICLE_TYPES } from '../constants/theme';
import { format } from 'date-fns';

interface JobCardProps {
  job: any;
  onPress: () => void;
  showStatus?: boolean;
}

export const JobCard: React.FC<JobCardProps> = ({ job, onPress, showStatus = true }) => {
  const itemType = ITEM_TYPES.find(i => i.id === job.item_type);
  const statusColor = JOB_STATUS_COLORS[job.status] || COLORS.gray;
  const statusLabel = JOB_STATUS_LABELS[job.status] || job.status;

  return (
    <TouchableOpacity style={styles.container} onPress={onPress} activeOpacity={0.8}>
      <View style={styles.header}>
        <View style={styles.iconContainer}>
          <Feather name={itemType?.icon as any || 'package'} size={24} color={COLORS.primary} />
        </View>
        <View style={styles.headerInfo}>
          <Text style={styles.itemType}>{itemType?.label || job.item_type}</Text>
          <Text style={styles.date}>
            {job.pickup_date} at {job.pickup_time}
          </Text>
        </View>
        {showStatus && (
          <View style={[styles.statusBadge, { backgroundColor: statusColor }]}>
            <Text style={styles.statusText}>{statusLabel}</Text>
          </View>
        )}
      </View>

      <View style={styles.locations}>
        <View style={styles.locationRow}>
          <Feather name="map-pin" size={16} color={COLORS.primary} />
          <Text style={styles.locationText} numberOfLines={1}>{job.pickup_location}</Text>
        </View>
        <View style={styles.dottedLine} />
        <View style={styles.locationRow}>
          <Feather name="flag" size={16} color={COLORS.danger} />
          <Text style={styles.locationText} numberOfLines={1}>{job.dropoff_location}</Text>
        </View>
      </View>

      <View style={styles.footer}>
        <View style={styles.vehicleInfo}>
          <MaterialCommunityIcons name={getVehicleIcon(job.vehicle_type) as any} size={18} color={COLORS.primary} />
          <Text style={styles.vehicleText}>{job.vehicle_type}</Text>
        </View>
        <View style={styles.footerTags}>
          {job.reported_late && (
            <View style={styles.lateTag}>
              <Feather name="alert-circle" size={12} color={COLORS.danger} />
              <Text style={styles.lateText}>Reported Late</Text>
            </View>
          )}
          {job.is_fragile && (
            <View style={styles.fragileTag}>
              <Feather name="alert-triangle" size={12} color={COLORS.warning} />
              <Text style={styles.fragileText}>Fragile</Text>
            </View>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 12,
    elevation: 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.primaryLight + '30',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerInfo: {
    flex: 1,
    marginLeft: 12,
  },
  itemType: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
  },
  date: {
    fontSize: 13,
    color: COLORS.gray,
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.white,
  },
  locations: {
    marginBottom: 12,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  locationText: {
    flex: 1,
    fontSize: 14,
    color: COLORS.darkGray,
  },
  dottedLine: {
    width: 1,
    height: 20,
    backgroundColor: COLORS.lightGray,
    marginLeft: 8,
    marginVertical: 4,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
  },
  footerTags: {
    flexDirection: 'row',
    gap: 6,
  },
  lateTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.danger + '20',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  lateText: {
    fontSize: 12,
    color: COLORS.danger,
    fontWeight: '600',
  },
  vehicleInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  vehicleText: {
    fontSize: 13,
    color: COLORS.gray,
    textTransform: 'capitalize',
  },
  fragileTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.warning + '20',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  fragileText: {
    fontSize: 12,
    color: COLORS.warning,
    fontWeight: '500',
  },
});
