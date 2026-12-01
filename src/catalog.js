export const RAM_OPTIONS = ['2 GB', '3 GB', '4 GB', '6 GB', '8 GB', '12 GB', '16 GB', '32 GB', '64 GB'];
export const STORAGE_OPTIONS = ['32 GB', '64 GB', '128 GB', '256 GB', '512 GB', '1 TB'];
export const SUBCATS = ['Headset', 'Charger', 'Power bank', 'Mouse pad', 'Mouse'];
export const DEFAULT_SUB = 'Headset';
export const CATEGORIES = [{ id: 'phone', label: 'Phone' }, { id: 'tv', label: 'TV' }, { id: 'accessory', label: 'Accessories' }];
// Phones and TVs are one per IMEI / serial number (qty 1); accessories are counted by qty.
export const isUnit = c => c === 'phone' || c === 'tv';
export const catLabel = (c, sub) => (c === 'accessory' ? `Accessory · ${sub || 'Other'}` : c === 'tv' ? 'TV' : 'Phone');

// The item type (row of the HSN list) for a category and accessory sub category.
// Mouse and Mouse pad are not in the HSN list yet: their HSN is typed by hand until the CA confirms the codes.
export const itemTypeOf = (category, sub) => (category === 'phone' ? 'Smartphone' : ({
  Headset: 'Earphones / headphones / earbuds', Charger: 'Charger / adapter', 'Power bank': 'Power bank',
}[sub] || null));
export const validEan = v => /^\d{8,13}$/.test((v || '').trim());
