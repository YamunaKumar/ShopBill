import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { G } from './InvoiceUI';

// One series = one colour (dataviz palette slot 1); no legend needed, the section title names it.
const BAR = '#257de0', BAR_ON = '#1a5fae';

// ₹ on the axis, short: 45k, 1.2L, 3.4Cr
const short = v => (v >= 1e7 ? `${+(v / 1e7).toFixed(1)}Cr` : v >= 1e5 ? `${+(v / 1e5).toFixed(1)}L` : v >= 1e3 ? `${+(v / 1e3).toFixed(1)}k` : `${Math.round(v)}`);
// a round top for the axis: 1, 2, 2.5 or 5 x 10^n above the biggest bar
function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map(m => m * p).find(m => m >= v);
}

// Vertical bar chart drawn with Views. bars: [{ label, full, value, note }]. Tap a bar: its date, amount and note
// show above the chart (the phone has no mouse hover). Thin bars, round top ends on the baseline, light grid.
export default function BarChart({ bars, height = 180, fmt = v => String(v) }) {
  const [sel, setSel] = useState(null);
  const [cw, setCw] = useState(0); // the width the bars can use (measured)
  if (!bars.length || !bars.some(b => b.value > 0)) return <Text style={st.empty}>No sales in this period.</Text>;
  const top = niceMax(Math.max(...bars.map(b => b.value)));
  // width per bar: the bars share the width there is (a whole month fits a phone); very many bars scroll sideways
  const slot = cw ? Math.max(9, cw / bars.length) : 22;
  const barW = Math.min(32, Math.max(4, Math.round(slot * 0.55))); // thin bars
  const every = Math.max(1, Math.ceil(40 / slot)); // a date label only every few bars when they are narrow
  const pick = sel != null ? bars[sel] : null;
  const best = bars.reduce((m, b, i) => (b.value > bars[m].value ? i : m), 0);
  return (
    <View style={{ padding: 12 }}>
      <Text style={st.info}>
        {pick ? <Text><Text style={st.infoB}>{pick.full || pick.label}</Text>{`  ${fmt(pick.value)}  ·  ${pick.note || ''}`}</Text>
          : <Text>Highest: <Text style={st.infoB}>{bars[best].full || bars[best].label}</Text>{`  ${fmt(bars[best].value)}   (tap a bar for its amount)`}</Text>}
      </Text>
      <View style={{ flexDirection: 'row' }}>
        {/* the axis: 0, half, top */}
        <View style={{ width: 44, height }}>
          {[1, 0.5, 0].map(f => (
            <Text key={f} style={[st.axis, { position: 'absolute', top: (1 - f) * height - 7, right: 6 }]}>{short(top * f)}</Text>
          ))}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} onLayout={e => setCw(e.nativeEvent.layout.width)}>
          <View>
            <View style={{ height, flexDirection: 'row', alignItems: 'flex-end' }}>
              {/* grid lines (half and top) and the baseline */}
              <View style={[st.grid, { top: 0 }]} />
              <View style={[st.grid, { top: height / 2 }]} />
              <View style={[st.base, { top: height - 1 }]} />
              {bars.map((b, i) => (
                <TouchableOpacity key={i} activeOpacity={0.7} onPress={() => setSel(sel === i ? null : i)}
                  accessibilityLabel={`${b.full || b.label}: ${fmt(b.value)}`}
                  style={{ width: slot, height, justifyContent: 'flex-end', alignItems: 'center' }}>
                  {b.value > 0 && (
                    <View style={{ width: barW, height: Math.max(2, (b.value / top) * (height - 1)), backgroundColor: sel === i ? BAR_ON : BAR,
                      borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
                  )}
                </TouchableOpacity>
              ))}
            </View>
            <View style={{ flexDirection: 'row' }}>
              {bars.map((b, i) => (
                <Text key={i} style={[st.xl, { width: slot }]} numberOfLines={1}>{i % every === 0 ? b.label : ''}</Text>
              ))}
            </View>
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  info: { color: G.mute, fontSize: 13, marginBottom: 10, minHeight: 18 },
  infoB: { color: G.ink, fontWeight: '700' },
  axis: { color: G.mute, fontSize: 11 },
  grid: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: '#EEF2F0' },
  base: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: '#C9D4CF' },
  xl: { color: G.mute, fontSize: 10, textAlign: 'center', marginTop: 4 },
  empty: { color: G.mute, padding: 12 },
});
