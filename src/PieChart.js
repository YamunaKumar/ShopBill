import React, { useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { G } from './InvoiceUI';

// Categorical colours in a fixed order (dataviz reference palette, light mode; never cycled).
// More than 8 parts: the smallest are folded into "Other" (grey).
export const PIE_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
export const OTHER = '#9AA5A0';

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
  if (rest.length) {
    out.push({ label: `Other (${rest.length})`, value: rest.reduce((n, p) => n + p.value, 0), color: OTHER,
      units: rest.some(p => p.units) ? rest.flatMap(p => p.units || []) : undefined }); // the stock rows, for the drill-down
  }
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
// onPick(label) (2026-12-12, drill-down): tapping a slice or a legend row picks that part; picked = its label
// (row highlighted). hover: on a computer, pointing at a legend row picks it too.
export default function PieChart({ parts, size = 180, centerLabel, fmt = v => String(v), onPick, picked, hover, chevron }) {
  const ps = pieParts(parts);
  const circleRef = useRef(null);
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
  // which slice is under the finger: the angle clockwise from the top, outside the hole
  // (page position of the tap minus the circle's page position: works on the phone and in the browser)
  const tapPie = e => {
    const { pageX, pageY } = e.nativeEvent || {};
    if (pageX == null || !circleRef.current) return;
    circleRef.current.measure((_x, _y, _w, _h, px, py) => pickAt(pageX - px, pageY - py));
  };
  const pickAt = (x, y) => {
    const dx = x - size / 2, dy = y - size / 2;
    if (Math.hypot(dx, dy) < hole / 2) return;
    const deg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
    let a = 0;
    for (const p of ps) { a += (p.value / total) * 360; if (deg <= a) { onPick(p.label); return; } }
  };
  const Circle = onPick ? Pressable : View;
  return (
    <View style={st.wrap}>
      <Circle ref={circleRef} onPress={onPick ? tapPie : undefined} accessibilityLabel={onPick ? 'Pie chart, tap a slice' : undefined}
        style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: '#fff' }}>
        {pieces}
        {ps.length > 1 && ps.map((p, i) => <Gap key={`g${i}`} size={size} angle={(ps.slice(0, i).reduce((n, x) => n + x.value, 0) / total) * 360} />)}
        <View style={[st.hole, { width: hole, height: hole, borderRadius: hole / 2, left: (size - hole) / 2, top: (size - hole) / 2 }]}>
          {!!centerLabel && <Text style={st.holeL}>{centerLabel}</Text>}
          <Text style={st.holeV} numberOfLines={1} adjustsFontSizeToFit>{fmt(total)}</Text>
        </View>
      </Circle>
      <View style={st.legend}>
        {ps.map(p => {
          const Row = onPick ? Pressable : View;
          return (
            <Row key={p.label} style={[st.lRow, picked === p.label && st.lPicked]} accessibilityRole={onPick ? 'button' : undefined}
              onPress={onPick ? () => onPick(p.label) : undefined} onHoverIn={onPick && hover ? () => onPick(p.label) : undefined}>
              <View style={[st.dot, { backgroundColor: p.color }]} />
              <Text style={st.lName} numberOfLines={1}>{p.label}{p.note ? <Text style={st.lNote}>{`  ${p.note}`}</Text> : null}</Text>
              <Text style={st.lVal}>{fmt(p.value)}</Text>
              <Text style={st.lPct}>{p.pct.toFixed(1)}%</Text>
              {chevron ? <Text style={st.chev}>›</Text> : null}
            </Row>
          );
        })}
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
  lPicked: { backgroundColor: '#E6F4EA' },
  chev: { color: '#0E5A3C', fontSize: 20, fontWeight: '700', marginLeft: 6, width: 12 },
  empty: { color: G.mute, padding: 12 },
});
