import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { activeShop, allShops } from './db';

// Shared by the Bill and Stock tabs so both show the same shop in the combo.
// Starts on the default shop ("Use this shop for billing", or the first shop added if none is marked).
let picked = null;
let lastActive = null;

export function useShop() {
  const [st, setSt] = useState({ shops: [], activeId: null, pickedId: null });

  const reload = useCallback(async () => {
    const act = await activeShop();
    const all = await allShops();
    if (lastActive !== null && lastActive !== act.id) picked = null; // default changed on the Shop tab: follow it
    lastActive = act.id;
    if (picked && !all.some(x => x.id === picked)) picked = null;
    setSt({ shops: all, activeId: act.id, pickedId: picked });
  }, []);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  const pick = id => { picked = id; setSt(s => ({ ...s, pickedId: id })); };
  const shop = st.shops.find(x => x.id === (st.pickedId ?? st.activeId));
  return { shops: st.shops, activeId: st.activeId, shop, pick, reload };
}
