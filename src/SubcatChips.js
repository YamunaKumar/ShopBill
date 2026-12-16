import React, { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SUBCATS } from './catalog';
import { addSubcat, customSubcats, renameSubcat } from './db';
import { Chip, s, C } from './ui';

// Accessory types: the built-in ones (Headset, Charger ...) and the ones the shop added (Smart Watch ...).
// One list for every screen, reloaded after an add or a rename.
let added = [];
const listeners = new Set();
export async function refreshSubcats() {
  added = await customSubcats();
  listeners.forEach(f => f(added));
}
export function useSubcats() {
  const [list, setList] = useState(added);
  useEffect(() => {
    listeners.add(setList);
    refreshSubcats();
    return () => listeners.delete(setList);
  }, []);
  return [...SUBCATS, ...list.filter(x => !SUBCATS.some(b => b.toLowerCase() === x.toLowerCase()))];
}

// The accessory type chips with a + chip at the end:
//  - + : a text box opens below the chips; the typed type is saved when Done is pressed or the box is left, and chosen;
//  - tap a type the shop added while it is chosen: the same box opens with its name to correct it (saved the same way,
//    and the stock, products and supplier invoice lines using the old name get the new one).
// Built-in types cannot be renamed.
export default function SubcatChips({ value, onSelect }) {
  const all = useSubcats();
  const [draft, setDraft] = useState(null); // { from: null (new) | old name, text }
  const busy = useRef(false);
  const row = useRef(null);
  const xs = useRef({}); // left edge of each chip in the row
  const shownFor = useRef(null);
  // the chosen type is scrolled into view (on opening and when it changes; Yamuna, 2026-12-16)
  const showChosen = (animated) => {
    const x = xs.current[value];
    if (x === undefined || !row.current || shownFor.current === value) return;
    shownFor.current = value;
    row.current.scrollTo({ x: Math.max(0, x - 40), animated });
  };
  useEffect(() => { shownFor.current = null; showChosen(true); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = async () => {
    if (!draft || busy.current) return;
    busy.current = true;
    try {
      const text = draft.text.trim();
      const same = all.find(x => x.toLowerCase() === text.toLowerCase());
      if (!text || (draft.from && text === draft.from)) return setDraft(null);
      if (draft.from) {
        if (same && same.toLowerCase() !== draft.from.toLowerCase()) return Alert.alert('Already in the list', `"${same}" is already an accessory type.`);
        const n = await renameSubcat(draft.from, text);
        await refreshSubcats();
        onSelect(n);
      } else if (same) {
        onSelect(same); // already there: just choose it
      } else {
        const n = await addSubcat(text);
        await refreshSubcats();
        onSelect(n);
        setTimeout(() => row.current && row.current.scrollToEnd({ animated: true }), 100); // show the new chip (last)
      }
      setDraft(null);
    } finally {
      busy.current = false;
    }
  };

  const tap = x => {
    const own = !SUBCATS.includes(x);
    if (own && value === x) setDraft({ from: x, text: x });
    else { setDraft(null); onSelect(x); }
  };

  return (
    <View style={{ marginBottom: 10 }}>
      <ScrollView ref={row} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {all.map(x => (
          <View key={x} onLayout={e => { xs.current[x] = e.nativeEvent.layout.x; if (x === value) showChosen(false); }}>
            <Chip title={x} on={value === x} onPress={() => tap(x)} />
          </View>
        ))}
        <TouchableOpacity onPress={() => setDraft({ from: null, text: '' })} accessibilityLabel="Add an accessory type"
          style={[s.chip, { borderColor: C.btn, borderWidth: 1.5, paddingHorizontal: 16 }]}>
          <Text style={{ color: C.btn, fontSize: 18, fontWeight: '800', lineHeight: 20 }}>+</Text>
        </TouchableOpacity>
      </ScrollView>
      {!!draft && (
        <View style={{ marginTop: 8 }}>
          <TextInput autoFocus value={draft.text} onChangeText={v => setDraft(d => ({ ...d, text: v }))} onSubmitEditing={commit} onBlur={commit}
            returnKeyType="done" autoCapitalize="words" placeholder={draft.from ? 'Accessory type name' : 'New accessory type, e.g. Smart Watch'}
            placeholderTextColor="#8A9692" style={[s.input, { borderColor: C.btn, borderWidth: 1.5 }]} />
          <Text style={[s.mute, { fontSize: 12, marginTop: 2 }]}>
            {draft.from ? 'Correct the name and press Done. It is saved by itself.' : 'Type the name and press Done. It is saved by itself.'}
          </Text>
        </View>
      )}
    </View>
  );
}
