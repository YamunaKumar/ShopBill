import React from 'react';
import { Dropdown } from './ui';

// Combo listing every shop; the default (the one marked "Use this shop for billing") is tagged.
export default function ShopPicker({ shops, activeId, shop, onPick, label = 'Shop', classic }) {
  if (!shop) return null;
  return (
    <Dropdown classic={classic} label={label} value={shop.id} onSelect={onPick}
      options={shops.map(x => ({ id: x.id, label: x.name + (x.id === activeId ? '  (default)' : '') }))} />
  );
}
