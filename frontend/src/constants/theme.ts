export const COLORS = {
  primary: '#16A34A',
  primaryDark: '#15803D',
  primaryLight: '#86EFAC',
  secondary: '#1F2937',
  background: '#F9FAFB',
  white: '#FFFFFF',
  black: '#111827',
  gray: '#6B7280',
  lightGray: '#E5E7EB',
  darkGray: '#374151',
  danger: '#EF4444',
  warning: '#F59E0B',
  success: '#10B981',
  info: '#3B82F6',
};

export const FONTS = {
  regular: 'System',
  medium: 'System',
  bold: 'System',
};

export const SIZES = {
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  radius: 12,
  radiusLg: 16,
};

export const VEHICLE_TYPES = [
  { id: 'van', label: 'Van', icon: 'truck', mcIcon: 'van-utility' },
  { id: 'truck', label: 'Truck', icon: 'truck', mcIcon: 'truck' },
  { id: 'bus', label: 'Bus', icon: 'bus', mcIcon: 'bus' },
  { id: 'small_vehicle', label: 'Small Vehicle', icon: 'car', mcIcon: 'car-hatchback' },
  { id: 'bakkie', label: 'Bakkie', icon: 'truck', mcIcon: 'truck-flatbed' },
];

// Helper to get MaterialCommunityIcons name for a vehicle type
export const getVehicleIcon = (vehicleType: string): string => {
  const type = VEHICLE_TYPES.find(v => v.id === vehicleType);
  return type?.mcIcon || 'truck';
};

export const BUS_SEAT_OPTIONS = [
  { id: 'mini_bus', label: 'Mini-bus (6-30 seats)' },
  { id: 'midi_bus', label: 'Midi-bus (22-42 seats)' },
  { id: 'coach', label: 'Coach/Carter bus (45-56 seats)' },
  { id: 'double_decker', label: 'Double-decker bus (60-80 seats)' },
  { id: 'high_capacity', label: 'Higher capacity single decker (70-77 seats)' },
];

export const BAKKIE_SIZE_OPTIONS = [
  { id: 'small_bakkie', label: 'Small Bakkie' },
  { id: 'big_bakkie', label: 'Big Bakkie' },
];

export const ITEM_TYPES = [
  { id: 'rubble_removal', label: 'Rubble Removal', icon: 'trash-2' },
  { id: 'furniture_moving', label: 'Furniture Moving', icon: 'home' },
  { id: 'long_distance', label: 'Long Distance Trips', icon: 'map' },
  { id: 'boxes', label: 'Boxes', icon: 'box' },
  { id: 'construction_materials', label: 'Construction Materials', icon: 'tool' },
  { id: 'office_equipment', label: 'Office Equipment', icon: 'briefcase' },
  { id: 'people', label: 'People', icon: 'users' },
  { id: 'staff_transport', label: 'Staff Transport', icon: 'users' },
  { id: 'other', label: 'Other', icon: 'package' },
];

export const JOB_STATUS_COLORS: Record<string, string> = {
  pending: '#F59E0B',
  has_quote: '#3B82F6',
  driver_assigned: '#8B5CF6',
  paid: '#22C55E',
  completed: '#6B7280',
};

export const JOB_STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  has_quote: 'Has Quote',
  driver_assigned: 'Driver Assigned',
  paid: 'Paid',
  completed: 'Completed',
};
