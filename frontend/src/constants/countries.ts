/**
 * Client-side mirror of the backend `COUNTRIES_DATA` dictionary.
 *
 * Why does this exist?
 *   The registration screen dropdowns previously relied ENTIRELY on
 *   `GET /api/countries` returning within a few hundred ms. On the live /
 *   deployed app that request can transiently fail (CORS, cold-start,
 *   ingress mis-route, or when `EXPO_PUBLIC_BACKEND_URL` is not baked into
 *   the web bundle for a specific deployment) — which left users staring
 *   at empty Country / Province pickers with no way to proceed.
 *
 *   Baking a copy of the same data into the bundle guarantees the
 *   registration flow is always usable. When the API call SUCCEEDS the
 *   fresh backend response replaces this fallback (so we can still update
 *   the master list from the backend without shipping a new mobile build).
 *
 *   Keep this file in sync with `/app/backend/server.py :: COUNTRIES_DATA`.
 */

export interface CountryInfo {
  currency: string;
  symbol: string;
  provinces: string[];
}

export const COUNTRIES_FALLBACK: Record<string, CountryInfo> = {
  'South Africa': {
    currency: 'ZAR',
    symbol: 'R',
    provinces: [
      'Eastern Cape',
      'Free State',
      'Gauteng',
      'KwaZulu-Natal',
      'Limpopo',
      'Mpumalanga',
      'North West',
      'Northern Cape',
      'Western Cape',
    ],
  },
  'United States': {
    currency: 'USD',
    symbol: '$',
    provinces: [
      'Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado',
      'Connecticut', 'Delaware', 'Florida', 'Georgia', 'Hawaii', 'Idaho',
      'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana',
      'Maine', 'Maryland', 'Massachusetts', 'Michigan', 'Minnesota',
      'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada',
      'New Hampshire', 'New Jersey', 'New Mexico', 'New York',
      'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma', 'Oregon',
      'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota',
      'Tennessee', 'Texas', 'Utah', 'Vermont', 'Virginia', 'Washington',
      'West Virginia', 'Wisconsin', 'Wyoming',
    ],
  },
  'United Kingdom': {
    currency: 'GBP',
    symbol: '£',
    provinces: ['England', 'Scotland', 'Wales', 'Northern Ireland'],
  },
  Nigeria: {
    currency: 'NGN',
    symbol: '₦',
    provinces: [
      'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa',
      'Benue', 'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti',
      'Enugu', 'FCT', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano',
      'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos', 'Nasarawa', 'Niger',
      'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto',
      'Taraba', 'Yobe', 'Zamfara',
    ],
  },
  Kenya: {
    currency: 'KES',
    symbol: 'KSh',
    provinces: [
      'Nairobi', 'Central', 'Coast', 'Eastern', 'North Eastern', 'Nyanza',
      'Rift Valley', 'Western',
    ],
  },
  Ghana: {
    currency: 'GHS',
    symbol: 'GH₵',
    provinces: [
      'Ashanti', 'Brong-Ahafo', 'Central', 'Eastern', 'Greater Accra',
      'Northern', 'Upper East', 'Upper West', 'Volta', 'Western',
    ],
  },
  Canada: {
    currency: 'CAD',
    symbol: 'C$',
    provinces: [
      'Alberta', 'British Columbia', 'Manitoba', 'New Brunswick',
      'Newfoundland and Labrador', 'Nova Scotia', 'Ontario',
      'Prince Edward Island', 'Quebec', 'Saskatchewan',
    ],
  },
  Australia: {
    currency: 'AUD',
    symbol: 'A$',
    provinces: [
      'New South Wales', 'Victoria', 'Queensland', 'Western Australia',
      'South Australia', 'Tasmania', 'Northern Territory',
      'Australian Capital Territory',
    ],
  },
  Germany: {
    currency: 'EUR',
    symbol: '€',
    provinces: [
      'Baden-Württemberg', 'Bavaria', 'Berlin', 'Brandenburg', 'Bremen',
      'Hamburg', 'Hesse', 'Lower Saxony', 'Mecklenburg-Vorpommern',
      'North Rhine-Westphalia', 'Rhineland-Palatinate', 'Saarland',
      'Saxony', 'Saxony-Anhalt', 'Schleswig-Holstein', 'Thuringia',
    ],
  },
  France: {
    currency: 'EUR',
    symbol: '€',
    provinces: [
      'Île-de-France', 'Auvergne-Rhône-Alpes', 'Hauts-de-France',
      'Nouvelle-Aquitaine', 'Occitanie', 'Grand Est',
      "Provence-Alpes-Côte d'Azur", 'Pays de la Loire', 'Bretagne',
      'Normandie', 'Bourgogne-Franche-Comté', 'Centre-Val de Loire',
      'Corse',
    ],
  },
  India: {
    currency: 'INR',
    symbol: '₹',
    provinces: [
      'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar',
      'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh',
      'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra',
      'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab',
      'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
      'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Delhi',
    ],
  },
  Brazil: {
    currency: 'BRL',
    symbol: 'R$',
    provinces: [
      'Acre', 'Alagoas', 'Amapá', 'Amazonas', 'Bahia', 'Ceará',
      'Distrito Federal', 'Espírito Santo', 'Goiás', 'Maranhão',
      'Mato Grosso', 'Mato Grosso do Sul', 'Minas Gerais', 'Pará',
      'Paraíba', 'Paraná', 'Pernambuco', 'Piauí', 'Rio de Janeiro',
      'Rio Grande do Norte', 'Rio Grande do Sul', 'Rondônia', 'Roraima',
      'Santa Catarina', 'São Paulo', 'Sergipe', 'Tocantins',
    ],
  },
  Mexico: {
    currency: 'MXN',
    symbol: '$',
    provinces: [
      'Aguascalientes', 'Baja California', 'Baja California Sur',
      'Campeche', 'Chiapas', 'Chihuahua', 'Coahuila', 'Colima', 'Durango',
      'Guanajuato', 'Guerrero', 'Hidalgo', 'Jalisco', 'México',
      'Mexico City', 'Michoacán', 'Morelos', 'Nayarit', 'Nuevo León',
      'Oaxaca', 'Puebla', 'Querétaro', 'Quintana Roo', 'San Luis Potosí',
      'Sinaloa', 'Sonora', 'Tabasco', 'Tamaulipas', 'Tlaxcala',
      'Veracruz', 'Yucatán', 'Zacatecas',
    ],
  },
  Japan: {
    currency: 'JPY',
    symbol: '¥',
    provinces: [
      'Hokkaido', 'Aomori', 'Iwate', 'Miyagi', 'Akita', 'Yamagata',
      'Fukushima', 'Ibaraki', 'Tochigi', 'Gunma', 'Saitama', 'Chiba',
      'Tokyo', 'Kanagawa', 'Niigata', 'Toyama', 'Ishikawa', 'Fukui',
      'Yamanashi', 'Nagano', 'Gifu', 'Shizuoka', 'Aichi', 'Mie', 'Shiga',
      'Kyoto', 'Osaka', 'Hyogo', 'Nara', 'Wakayama', 'Tottori', 'Shimane',
      'Okayama', 'Hiroshima', 'Yamaguchi', 'Tokushima', 'Kagawa', 'Ehime',
      'Kochi', 'Fukuoka', 'Saga', 'Nagasaki', 'Kumamoto', 'Oita',
      'Miyazaki', 'Kagoshima', 'Okinawa',
    ],
  },
  China: {
    currency: 'CNY',
    symbol: '¥',
    provinces: [
      'Beijing', 'Shanghai', 'Tianjin', 'Chongqing', 'Hebei', 'Shanxi',
      'Liaoning', 'Jilin', 'Heilongjiang', 'Jiangsu', 'Zhejiang', 'Anhui',
      'Fujian', 'Jiangxi', 'Shandong', 'Henan', 'Hubei', 'Hunan',
      'Guangdong', 'Hainan', 'Sichuan', 'Guizhou', 'Yunnan', 'Shaanxi',
      'Gansu', 'Qinghai',
    ],
  },
  'United Arab Emirates': {
    currency: 'AED',
    symbol: 'د.إ',
    provinces: [
      'Abu Dhabi', 'Dubai', 'Sharjah', 'Ajman', 'Umm Al Quwain',
      'Ras Al Khaimah', 'Fujairah',
    ],
  },
  'Saudi Arabia': {
    currency: 'SAR',
    symbol: '﷼',
    provinces: [
      'Riyadh', 'Makkah', 'Madinah', 'Eastern Province', 'Asir', 'Tabuk',
      'Hail', 'Northern Borders', 'Jazan', 'Najran', 'Al-Bahah',
      'Al-Jawf', 'Qassim',
    ],
  },
  Egypt: {
    currency: 'EGP',
    symbol: 'E£',
    provinces: [
      'Cairo', 'Alexandria', 'Giza', 'Shubra El Kheima', 'Port Said',
      'Suez', 'Luxor', 'Aswan',
    ],
  },
  Zimbabwe: {
    currency: 'ZWL',
    symbol: 'Z$',
    provinces: [
      'Bulawayo', 'Harare', 'Manicaland', 'Mashonaland Central',
      'Mashonaland East', 'Mashonaland West', 'Masvingo',
      'Matabeleland North', 'Matabeleland South', 'Midlands',
    ],
  },
  Botswana: {
    currency: 'BWP',
    symbol: 'P',
    provinces: [
      'Central', 'Ghanzi', 'Kgalagadi', 'Kgatleng', 'Kweneng',
      'North-East', 'North-West', 'South-East', 'Southern',
    ],
  },
  Namibia: {
    currency: 'NAD',
    symbol: 'N$',
    provinces: [
      'Erongo', 'Hardap', 'Karas', 'Kavango East', 'Kavango West',
      'Khomas', 'Kunene', 'Ohangwena', 'Omaheke', 'Omusati', 'Oshana',
      'Oshikoto', 'Otjozondjupa', 'Zambezi',
    ],
  },
  Mozambique: {
    currency: 'MZN',
    symbol: 'MT',
    provinces: [
      'Cabo Delgado', 'Gaza', 'Inhambane', 'Manica', 'Maputo',
      'Maputo City', 'Nampula', 'Niassa', 'Sofala', 'Tete', 'Zambezia',
    ],
  },
};
