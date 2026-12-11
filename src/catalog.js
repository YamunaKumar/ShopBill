export const RAM_OPTIONS = ['2 GB', '3 GB', '4 GB', '6 GB', '8 GB', '12 GB', '16 GB', '32 GB', '64 GB'];
export const STORAGE_OPTIONS = ['32 GB', '64 GB', '128 GB', '256 GB', '512 GB', '1 TB'];
export const SUBCATS = ['Headset', 'Charger', 'Power bank', 'Mouse pad', 'Mouse'];
export const DEFAULT_SUB = 'Headset';
export const CATEGORIES = [{ id: 'phone', label: 'Phone' }, { id: 'tv', label: 'TV' }, { id: 'accessory', label: 'Accessories' }];
// Phones and TVs are one per IMEI / serial number (qty 1); accessories are counted by qty.
export const isUnit = c => c === 'phone' || c === 'tv';
// One stock row: a phone is always one unit; a TV is one unit only when it has a serial number
// (a TV without a serial number is counted by qty, like an accessory).
export const isUnitItem = r => { const c = (r && r.category) || 'phone'; return c === 'phone' || (c === 'tv' && !!String(r.serial || '').trim()); };
// A category added by the shop (e.g. 'Smart Watch') is stored by its name and shown as it is.
export const catLabel = (c, sub) => (c === 'accessory' ? `Accessory · ${sub || 'Other'}` : c === 'tv' ? 'TV' : !c || c === 'phone' ? 'Phone'
  : c === 'other' ? 'New item' : c);
// Invoice items whose category is not known yet: a Fee (not stock) or a Product (its category is chosen in a popup)
export const OTHER = 'other';
export const NEW_ITEM_CATEGORIES = [...CATEGORIES, { id: OTHER, label: 'Other' }];
export const OTHER_SUBS = ['Fee', 'Product'];

// The item type (row of the HSN list) for a category and accessory sub category.
// Mouse and Mouse pad are not in the HSN list yet: their HSN is typed by hand until the CA confirms the codes.
export const itemTypeOf = (category, sub) => (category === 'phone' ? 'Smartphone' : ({
  Headset: 'Earphones / headphones / earbuds', Charger: 'Charger / adapter', 'Power bank': 'Power bank',
}[sub] || null));
export const validEan = v => /^\d{8,13}$/.test((v || '').trim());
// TVs: the screen size in inches instead of a colour. Guessed from the model name ("NVY 32 NVA32SNR1" -> 32).
export const INCH_OPTIONS = ['24', '32', '40', '43', '50', '55', '65', '75', '85'];
export const guessInch = name => {
  const t = String(name || '');
  const cm = t.match(/(\d{2,3})\s*cm\b/i); // "108 cm" = 43 inch
  if (cm) return String(Math.round(Number(cm[1]) / 2.54));
  const m = t.match(/(\d{2,3})\s*(?:inch|in\b|"|\u201D)/i) || t.match(/\b([2-9]\d)\b/);
  return m ? m[1] : '';
};
