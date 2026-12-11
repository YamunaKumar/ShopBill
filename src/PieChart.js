import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { G } from './InvoiceUI';

// Categorical colours in a fixed order (dataviz reference palette, light mode; never cycled).
// More than 8 parts: the smallest are folded into "Other" (grey).
export const PIE_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const OTHER = '#9AA5A0';

// parts: [{ label, value, note, color? }] -> the 8 biggest (7 + "Other" when there are more), each with its colour and %.
// A part with its own colour keeps it and its place (fixed things like In stock / Sold never swap colours).
export function pieParts(parts) {
  if (parts.some(p => p.color)) {
    const fixed = parts.filter(p => p.value > 0);
    const sum = fixed.reduce((n, p) => n + p.value, 0);
    return fixed.map(p => ({ ...p, pct: sum ? (p.value / sum) * 100 : 0 }));
  }
  const list = parts.filter(p => p.value > 0).sort((a, b) => b.value - a.value);
  const top = list.length > 8 ? list.slice(0, 7) : list;
  const rest = list.length > 8 ? list.slice(7) : [];
  const out = top.map((p, i) => ({ ...p, color: PIE_COLORS[i] }));
  if (rest.length) out.push({ label: `Other (${rest.length})`, value: rest.reduce((n, p) => n + p.value, 0), color: OTHER });
  const total = out.reduce((n, p) => n + p.value, 0);
  return out.map(p => ({ ...p, pct: total ? (p.value / total) * 100 : 0 }));
}

// One wedge of at most 180°, starting at `start` degrees (clockwise from the top), drawn with plain Views
// (no chart library): a half disc turned into the right half of the circle, which is clipped.
function Wedge({ size, start, sweep, color }) {
  const h = size / 2;
  return (
    <View style={[StyleSheet.absoluteFill, { transform: [{ rotate: `${start}deg` }] }]}>
      <View style={{ position: 'absolute', left: h, top: 0, width: h, height: size, overflow: 'hidden' }}>
        <View style={{ position: 'absolute', left: -h, top: 0, width: size, height: size, transform: [{ rotate: `${sweep}deg` }] }}>
          <View style={{ width: h, height: size, backgroundColor: color, borderTopLeftRadius: h, borderBottomLeftRadius: h }} />
        </View>
      </View>
    </View>
  );
}

// a thin white line from the centre to the edge at `angle` (the 2px gap between slices)
const Gap = ({ size, angle }) => (
  <View style={[StyleSheet.absoluteFill, { transform: [{ rotate: `${angle}deg` }] }]}>
    <View style={{ position: 'absolute', left: size / 2 - 1, top: 0, width: 2, height: size / 2, backgroundColor: '#fff' }} />
  </View>
);

// Donut chart with the total in the middle and a legend (colour, name, amount, %) - the legend always shows,
// so no part is told apart by colour alone. fmt: how amounts are written.
export default function PieChart({ parts, size = 180, centerLabel, fmt = v => String(v) }) {
  const ps = pieParts(parts);
  const total = ps.reduce((n, p) => n + p.value, 0);
  if (!total) return <Text style={st.empty}>Nothing to show.</Text>;
  const pieces = [];
  let at = 0;
  ps.forEach((p, i) => {
    let sweep = (p.value / total) * 360;
    let start = at;
    let more = false;
    while (sweep > 0.01) { // more than 180°: two wedges; the second starts 3° back over the first, so no seam shows
      const a = Math.min(sweep, 180);
      const back = more ? 3 : 0;
      pieces.push(<Wedge key={`${i}-${start}`} size={size} start={start - back} sweep={a + back + (ps.length > 1 ? 0.6 : 0)} color={p.color} />);
      start += a; sweep -= a; more = true;
    }
    at += (p.value / total) * 360;
  });
  const hole = size * 0.58;
  return (
    <View style={st.wrap}>
      <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: '#fff' }}>
        {pieces}
        {ps.length > 1 && ps.map((p, i) => <Gap key={`g${i}`} size={size} angle={(ps.slice(0, i).reduce((n, x) => n + x.value, 0) / total) * 360} />)}
        <View style={[st.hole, { width: hole, height: hole, borderRadius: hole / 2, left: (size - hole) / 2, top: (size - hole) / 2 }]}>
          {!!centerLabel && <Text style={st.holeL}>{centerLabel}</Text>}
          <Text style={st.holeV} numberOfLines={1} adjustsFontSizeToFit>{fmt(total)}</Text>
        </View>
      </View>
      <View style={st.legend}>
        {ps.map(p => (
          <View key={p.label} style={st.lRow}>
            <View style={[st.dot, { backgroundColor: p.color }]} />
            <Text style={st.lName} numberOfLines={1}>{p.label}{p.note ? <Text style={st.lNote}>{`  ${p.note}`}</Text> : null}</Text>
            <Text style={st.lVal}>{fmt(p.value)}</Text>
            <Text style={st.lPct}>{p.pct.toFixed(1)}%</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', padding: 12 },
  hole: { position: 'absolute', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  holeL: { color: G.mute, fontSize: 11 },
  holeV: { color: G.ink, fontSize: 14, fontWeight: '800' },
  legend: { flexGrow: 1, flexBasis: 240, marginLeft: 12, marginTop: 8 },
  lRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 5, borderBottomWidth: 1, borderColor: G.line },
  dot: { width: 12, height: 12, borderRadius: 3, marginRight: 8 },
  lName: { flex: 1, color: G.ink, fontSize: 14 },
  lNote: { color: G.mute, fontSize: 12 },
  lVal: { color: G.ink, fontSize: 14, fontWeight: '700', marginLeft: 8 },
  lPct: { color: G.mute, fontSize: 13, width: 56, textAlign: 'right' },
  empty: { color: G.mute, padding: 12 },
});
