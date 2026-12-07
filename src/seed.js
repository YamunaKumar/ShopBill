// Starting data for the HSN list and the Brand list (from "Mobile Shop HSN & Brand Master", GST rates as of Nov 2026).
// Loaded once, the first time the app opens. Rows can be added later in the app.
// [item type, category, HSN 4-digit, HSN detailed, GST %, note]
export const HSN_SEED = [
  ['Smartphone', 'phone', '8517', '85171300', 18, 'Rate unchanged by GST 2.0 (22 Sep 2025)'],
  ['Feature / keypad phone', 'phone', '8517', '85171400', 18, ''],
  ['Used / refurbished phone', 'phone', '8517', '85171300', 18, 'If no ITC was claimed on purchase, GST may be charged only on the margin. Confirm with your CA.'],
  ['Smartwatch / fitness band', 'accessory', '8517', '851762', 18, 'Classification varies by product; confirm with your CA'],
  ['Charger / adapter', 'accessory', '8504', '850440', 18, ''],
  ['USB / data cable', 'accessory', '8544', '854442', 18, 'Not 8504'],
  ['Earphones / headphones / earbuds', 'accessory', '8518', '851830', 18, ''],
  ['Bluetooth speaker', 'accessory', '8518', '', 18, ''],
  ['Power bank', 'accessory', '8507', '85076000', 18, ''],
  ['Phone battery (Li-ion)', 'accessory', '8507', '85076000', 18, ''],
  ['Memory card / pendrive', 'accessory', '8523', '852351', 18, ''],
  ['Tempered glass', 'accessory', '7007', '', 18, 'Glass protectors'],
  ['Plastic screen guard', 'accessory', '3919', '', 18, 'Plastic film protectors'],
  ['Back cover (plastic / silicone)', 'accessory', '3926', '', 18, 'Covers are classified by material'],
  ['Flip / leather cover', 'accessory', '4202', '', 18, 'Covers are classified by material'],
];

// [brand, manufacturer (company / group), country, category]
export const BRAND_SEED = [
  ['Samsung', 'Samsung Electronics', 'South Korea', 'phone'],
  ['Vivo', 'vivo', 'China', 'phone'],
  ['iQOO', 'vivo (sub-brand)', 'China', 'phone'],
  ['OPPO', 'OPPO', 'China', 'phone'],
  ['realme', 'realme', 'China', 'phone'],
  ['OnePlus', 'OnePlus', 'China', 'phone'],
  ['Xiaomi / Redmi / POCO', 'Xiaomi', 'China', 'phone'],
  ['Apple', 'Apple', 'USA', 'phone'],
  ['Motorola', 'Motorola Mobility (Lenovo)', 'USA / China', 'phone'],
  ['Google Pixel', 'Google', 'USA', 'phone'],
  ['Nothing / CMF', 'Nothing Technology', 'UK', 'phone'],
  ['Infinix / Tecno / itel', 'Transsion Holdings', 'China', 'phone'],
  ['Lava', 'Lava International', 'India', 'phone'],
  ['Ai+', 'NxtQuantum Shift Technologies', 'India', 'phone'],
  ['HMD / Nokia', 'HMD Global', 'Finland', 'phone'],
  ['Honor', 'Honor Device Co.', 'China', 'phone'],
  ['boAt', 'Imagine Marketing', 'India', 'accessory'],
  ['Noise', 'Noise', 'India', 'accessory'],
  ['Portronics', 'Portronics', 'India', 'accessory'],
  ['Ambrane', 'Ambrane', 'India', 'accessory'],
  ['JBL', 'Harman (Samsung)', 'USA', 'accessory'],
  ['Sony', 'Sony', 'Japan', 'accessory'],
  ['Anker', 'Anker Innovations', 'China', 'accessory'],
  ['SanDisk', 'Sandisk', 'USA', 'accessory'],
];
