import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { allShops } from '../db';
import { fmtInput, parseInput } from '../dt';
import { GSection, Tile, G } from '../InvoiceUI';
import { Btn, Chip, DateTimeField, Dropdown, Segmented, s, C, SearchBox, titleCase } from '../ui';
import { PERIODS, REPORTS, buildReport, cellText, periodRange, reportCsv, reportHtml, stockCells, stockSections } from '../reports';
import { printReport, saveCsv } from '../reportExport';
import PieChart, { pieParts } from '../PieChart';
import BarChart from '../BarChart';
import { money } from '../invoice';
import { isStaff } from '../sync';

// header icons: a small pie (switch to the chart) and a small table (switch to the table), drawn with Views
const PieIcon = () => (
  <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: G.dark, overflow: 'hidden' }}>
    <View style={{ position: 'absolute', right: 0, top: 0, width: 8, height: 8, backgroundColor: G.dark }} />
  </View>
);
const BarIcon = () => (
  <View style={{ width: 20, height: 18, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', borderBottomWidth: 2, borderColor: G.dark }}>
    {[8, 14, 10].map((h, i) => <View key={i} style={{ width: 4, height: h, backgroundColor: G.dark, borderTopLeftRadius: 1, borderTopRightRadius: 1 }} />)}
  </View>
);
const TableIcon = () => (
  <View style={{ width: 20, height: 18, borderWidth: 2, borderColor: G.dark, borderRadius: 2, justifyContent: 'space-evenly' }}>
    <View style={{ height: 2, backgroundColor: G.dark }} />
    <View style={{ height: 2, backgroundColor: G.dark }} />
  </View>
);

// Reports (menu "Reports"): choose the report, the shop and the period; the report is shown as tiles and tables,
// and can be printed / saved as PDF or downloaded as an Excel (CSV) file. Stock value is "now" (no period).
export default function ReportsScreen() {
  const [rep, setRep] = useState('sales');
  const [shops, setShops] = useState([]);
  const [shop, setShop] = useState('all');
  const [period, setPeriod] = useState('month');
  const first = new Date(); first.setDate(1); first.setHours(0, 0, 0, 0);
  const [from, setFrom] = useState(fmtInput(first));
  const [to, setTo] = useState(fmtInput(new Date()));
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0); // read again when the page is opened
  const [tableView, setTableView] = useState({}); // section title -> true: show the table instead of the pie chart
  const [pieMode, setPieMode] = useState({}); // section title -> the pie's switch (e.g. 'stock' | 'sold')
  const { width } = useWindowDimensions();
  const wide = width >= 720;
  const staff = isStaff(); // reports are for the owner only

  useFocusEffect(useCallback(() => {
    allShops().then(setShops).catch(() => {});
    setTick(t => t + 1);
  }, []));

  const custom = period === 'custom' ? { from: parseInput(from), to: parseInput(to) } : null;
  const range = periodRange(period, custom);
  const rangeKey = range ? `${range.from}|${range.to}` : '';
  useEffect(() => {
    let live = true;
    if (rep !== 'stock' && !range) { setData(null); setErr('Type both dates as YYYY-MM-DD HH:mm (or use the calendar).'); return undefined; }
    if (range && range.from >= range.to) { setData(null); setErr('The "To" date must be after the "From" date.'); return undefined; }
    setErr(''); setBusy(true);
    buildReport(rep, shop, range)
      .then(r => { if (live) setData(r); })
      .catch(e => { if (live) { setData(null); setErr(String((e && e.message) || e)); } })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [rep, shop, rangeKey, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const shopName = shop === 'all' ? 'All shops' : (shops.find(x => x.id === shop) || {}).name || '';
  const fileName = data ? `${data.title}-${(data.sub || 'now').replace(/[^0-9A-Za-z]+/g, '-')}`.replace(/\s+/g, '-') : 'Report';
  const doPrint = async () => {
    try { await printReport(reportHtml(data, shopName), fileName); } catch (e) { Alert.alert('Could not print', String((e && e.message) || e)); }
  };
  const doCsv = async () => {
    try { await saveCsv(reportCsv(data, shopName), fileName); } catch (e) { Alert.alert('Could not save the Excel file', String((e && e.message) || e)); }
  };

  if (staff) return <View style={s.screen}><Text style={s.mute}>Reports are only for the shop owner.</Text></View>;
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
      {/* which report */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
        {REPORTS.filter(r => !r.hidden).map(r => <Chip key={r.id} title={r.label} on={rep === r.id} onPress={() => setRep(r.id)} />)}
      </ScrollView>
      {/* shop and period: one white filter card (Stock page look, 2026-12-16) */}
      <View style={st.controls}>
      <View style={[s.row, { flexWrap: 'wrap' }]}>
        <View style={{ flex: 1, minWidth: 160, marginRight: 8 }}>
          <Dropdown label="Shop" value={shop} onSelect={setShop} options={[{ id: 'all', label: 'All shops' }, ...shops.map(x => ({ id: x.id, label: x.name }))]} />
        </View>
        {rep !== 'stock' && (
          <View style={{ flex: 1, minWidth: 160 }}>
            <Dropdown label="Period" value={period} onSelect={setPeriod} options={PERIODS} />
          </View>
        )}
      </View>
      {rep !== 'stock' && period === 'custom' && (
        <View style={wide ? s.row : null}>
          <DateTimeField label="From" value={from} onChange={setFrom} style={wide ? { flex: 1, marginRight: 8 } : null} />
          <DateTimeField label="To" value={to} onChange={setTo} style={wide ? { flex: 1 } : null} />
        </View>
      )}
      </View>

      {!!err && <Text style={{ color: C.warn, marginBottom: 10 }}>{err}</Text>}
      {busy && !data && <ActivityIndicator color={C.btn} style={{ marginVertical: 20 }} />}

      {data && (
        <View>
          <View style={st.head}>
            <Text style={st.title}>{titleCase(data.title)}</Text>
            <Text style={st.sub}>{[shopName, data.sub].filter(Boolean).join(' · ')}</Text>
          </View>
          <View style={st.tiles}>
            {data.cards.map(c => (
              <View key={c.label} style={{ width: wide ? '24%' : '48.5%', marginBottom: 8 }}>
                <Tile label={c.label} value={c.value} green={c.green} style={{ marginBottom: 0 }} />
              </View>
            ))}
          </View>
          {data.tables.map(t => {
            // tables with a chart open as the chart (pie or bars); the icon in the header switches chart <-> table
            const hasChart = !!(t.chart || t.bars);
            const asTable = !hasChart || !!tableView[t.title];
            const action = hasChart ? (
              <TouchableOpacity onPress={() => setTableView(v => ({ ...v, [t.title]: !v[t.title] }))} hitSlop={8} style={st.viewBtn}
                accessibilityLabel={asTable ? `Show ${t.title} as a chart` : `Show ${t.title} as a table`}>
                {asTable ? (t.bars ? <BarIcon /> : <PieIcon />) : <TableIcon />}
              </TouchableOpacity>
            ) : null;
            return (
              <GSection key={t.title} title={t.title} action={action}>
                {asTable ? (t.sections ? <GroupedStock t={t} /> : drillable(t.chart)
                  ? <DrillTable chart={t.chart} mode={pieMode[t.title]} onMode={m => setPieMode(v => ({ ...v, [t.title]: m }))} />
                  : <ReportTable t={t} />)
                  : t.bars ? <BarChart bars={t.bars} fmt={v => `₹ ${money(v)}`} />
                  : <ChartView chart={t.chart} mode={pieMode[t.title]} onMode={m => setPieMode(v => ({ ...v, [t.title]: m }))} />}
              </GSection>
            );
          })}
          {data.notes.map(n => <Text key={n} style={st.note}>{n}</Text>)}
        </View>
      )}
    </ScrollView>
    {/* Print / Save PDF and Download Excel fixed at the bottom, do not scroll (Yamuna, 2026-12-16) */}
    {!!data && (
      <View style={st.actionBar}>
        <Btn title="Print / Save PDF" onPress={doPrint} style={{ flex: 1, marginRight: 8 }} />
        <Btn title="Download Excel" kind="ghost" onPress={doCsv} style={{ flex: 1 }} />
      </View>
    )}
    </View>
  );
}

// a pie chart; with modes (In stock | Sold | All) a combo above it chooses which values it shows,
// and the mode's total amount is shown under the pie
// Drill-down (Yamuna, 2026-12-12), when the chart (or its mode) has `drill` and its parts carry `units` (stock rows).
// Everything stays on this page; "‹ Back" goes up one level.
//   'brand':    brand pie -> tap a brand: its models -> tap a model: Colour | Memory pie -> tap a slice: its IMEI list
//   'variants': model pie -> tap a model: Colour | Memory pie -> tap a slice: its IMEI list
//   'list':     tap a slice -> its IMEI list
// 2026-12-13: every report pie drills down: category -> brand -> model -> colour / memory -> IMEIs; status (In stock /
// Sold) -> category -> ...
const STEPS = { status: ['category', 'brand', 'model', 'variant'], category: ['brand', 'model', 'variant'], brand: ['model', 'variant'], variants: ['variant'], list: [] };
const BACK = { status: 'In stock / Sold', category: 'categories', brand: 'brands', model: 'models' };
const FIRST = { status: 'status', category: 'category', brand: 'brand' }; // what the first pie shows (else models)
const unitsText = n => `${n} ${n === 1 ? 'unit' : 'units'}`;
const qtyOf = list => list.reduce((n, x) => n + (Number(x.qty) || 0), 0);
// count: the pie counts units (charts in units), else the amount
function groupUnits(list, by, count) {
  const m = new Map();
  const keyOf = x => (by === 'model' ? x.name : by === 'memory' ? x.storage : by === 'brand' ? x.brand : by === 'category' ? x.catLabel : x.color);
  for (const x of list) {
    const k = String(keyOf(x) || '').trim() || (by === 'brand' ? 'No brand' : 'Not set');
    const v = m.get(k) || { units: [], t: 0 };
    v.units.push(x); v.t += (Number(x.price) || 0) * (Number(x.qty) || 0); m.set(k, v);
  }
  return [...m].map(([label, v]) => {
    const q = qtyOf(v.units);
    return { label, value: count ? q : Math.round(v.t * 100) / 100, note: count ? `₹ ${money(v.t)}` : unitsText(q), units: v.units };
  }).sort((a, b) => b.value - a.value);
}

// the stock rows of one slice: model, colour / memory / RAM, IMEI 1 + 2 or serial, units
function ImeiList({ title, units, onClose }) {
  return (
    <View style={st.imeiBox}>
      <View style={st.imeiHead}>
        <Text style={st.imeiTitle}>{title} – {unitsText(qtyOf(units))}</Text>
        <TouchableOpacity onPress={onClose} accessibilityLabel="Close IMEI list" hitSlop={10}><Text style={st.imeiX}>✕</Text></TouchableOpacity>
      </View>
      {units.map((x, i) => {
        const codes = [x.imei && `IMEI 1: ${x.imei}`, x.imei2 && `IMEI 2: ${x.imei2}`, x.serial && `Serial: ${x.serial}`].filter(Boolean);
        return (
          <View key={i} style={st.imeiRow}>
            <View style={{ flex: 1 }}>
              <Text style={st.imeiName}>{x.name || '-'}</Text>
              <Text style={st.imeiSub}>{[x.color, x.storage, x.ram && `${x.ram} RAM`].filter(Boolean).join(' · ') || ' '}</Text>
              {codes.length ? codes.map(c => <Text key={c} style={st.imeiCode} selectable>{c}</Text>)
                : <Text style={st.imeiSub}>No IMEI / serial (counted by quantity)</Text>}
            </View>
            <Text style={st.imeiQty}>{unitsText(Number(x.qty) || 0)}</Text>
          </View>
        );
      })}
    </View>
  );
}

// the drill-down state of one report section, shared by its pie (ChartView) and its table (DrillTable)
function useDrill(chart, mode) {
  const m = chart.modes ? chart.modes.find(x => x.id === mode) || chart.modes[0] : chart;
  const [path, setPath] = useState([]);    // the slices tapped so far, e.g. ['Vivo', 'Vivo Y39']
  const [by, setBy] = useState('color');   // Colour | Memory switch
  const [pick, setPick] = useState(null);  // the slice whose IMEIs are listed
  useEffect(() => { setPath([]); setPick(null); }, [m.id, chart]);
  const steps = STEPS[m.drill] || [];
  // walk down the tapped path: the parts shown at each level
  let parts = m.drill ? pieParts(m.parts) : m.parts, ok = true;
  for (let i = 0; i < path.length && ok; i++) {
    // the table lists every row (no "Other"), so look in the full list too
    const p = parts.find(x => x.label === path[i] && x.units) || (i === 0 && m.parts.find(x => x.label === path[i] && x.units));
    if (!p) { ok = false; break; }
    parts = groupUnits(p.units, steps[i] === 'variant' ? by : steps[i], !!chart.units);
  }
  const depth = ok ? path.length : 0;
  if (!ok && path.length) parts = m.drill ? pieParts(m.parts) : m.parts;
  const step = depth ? steps[depth - 1] : null;      // what this level shows: 'model' | 'variant' | ... | null (the first level)
  const canOpen = !!m.drill && depth < steps.length; // tapping a slice opens the next level
  const shown = path.slice(0, depth);
  const open = l => { setPath([...shown, l]); setBy('color'); setPick(null); };
  const back = () => { setPath(shown.slice(0, -1)); setPick(null); };
  const levelNames = [FIRST[m.drill] || 'model', ...steps];
  const backTo = depth ? BACK[levelNames[depth - 1]] : null;
  const level = levelNames[depth];                   // the name of what this level lists
  return { m, parts, depth, steps, step, canOpen, shown, open, back, backTo, level, by, setBy, pick, setPick };
}

function ChartView({ chart, mode, onMode }) {
  const fmt = chart.units ? v => `${v} ${v === 1 ? 'unit' : 'units'}` : v => `₹ ${money(v)}`;
  const { m, parts, depth, steps, step, canOpen, shown, open, back, backTo, by, setBy, pick, setPick } = useDrill(chart, mode);
  const listed = !canOpen && pick && parts.find(p => p.label === pick && p.units);
  const onPick = !m.drill ? undefined : canOpen ? open : setPick;
  const nextStep = steps[depth];
  const hint = !m.drill || listed ? null
    : nextStep === 'category' ? 'Tap In stock or Sold to see its categories.'
    : nextStep === 'brand' ? 'Tap a category to see its brands.'
    : nextStep === 'model' ? 'Tap a brand to see its models.'
    : nextStep === 'variant' ? 'Tap a model to see its colours and memory.'
    : step === 'variant' ? `Tap a ${by === 'memory' ? 'memory size' : 'colour'} to see its IMEI numbers.`
    : 'Tap a slice or a name to see its IMEI numbers.';
  return (
    <View>
      {!!chart.modes && !depth && (
        <View style={st.modeRow}>
          <Dropdown inline value={m.id} options={chart.modes.map(x => ({ id: x.id, label: x.label }))} onSelect={onMode} />
        </View>
      )}
      {depth > 0 && (
        <>
          <TouchableOpacity onPress={back} style={st.backRow} accessibilityRole="button">
            <Text style={st.backT}>‹ Back{backTo ? ` to ${backTo}` : ''}</Text>
          </TouchableOpacity>
          <Text style={st.drillTitle}>{shown.join(' › ')} – {unitsText(parts.reduce((n, p) => n + qtyOf(p.units || []), 0))}</Text>
          {step === 'variant' && (
            <View style={st.drillSeg}>
              <Segmented value={by} options={[{ id: 'color', label: 'Colour' }, { id: 'memory', label: 'Memory' }]} onSelect={v => { setBy(v); setPick(null); }} />
            </View>
          )}
        </>
      )}
      <PieChart parts={parts} centerLabel={depth ? shown[depth - 1] : m.center} fmt={depth && !chart.units ? v => `₹ ${money(v)}` : fmt}
        onPick={onPick} picked={canOpen ? null : pick} hover={!canOpen} chevron={canOpen} />
      {hint ? <Text style={st.drillHint}>{hint}</Text> : null}
      {listed ? <ImeiList title={[...shown, listed.label].join(' · ')} units={listed.units} onClose={() => setPick(null)} /> : null}
      {!depth && m.amount != null && (
        <View style={st.amtRow}>
          <Text style={st.amtL}>{m.amountLabel || 'Total amount'}</Text>
          <Text style={st.amtV}>₹ {money(m.amount)}</Text>
        </View>
      )}
    </View>
  );
}

// The table view of a section whose pie drills down (Yamuna, 2026-12-13): the same levels as the pie. Each row = one
// slice (name, units, amount); tap a row (›) to open its next level; at the last level a row opens its IMEI list.
// Print and Excel still use the flat table.
const LEVEL_COL = { status: 'Status', category: 'Category', brand: 'Brand', model: 'Model' };
function DrillTable({ chart, mode, onMode }) {
  const { m, parts, depth, step, canOpen, shown, open, back, backTo, level, by, setBy, pick, setPick } = useDrill(chart, mode);
  const all = depth ? parts : m.parts;                // every row, not the pie's "7 biggest + Other"
  const amt = p => (p.units ? p.units.reduce((n, x) => n + (Number(x.price) || 0) * (Number(x.qty) || 0), 0) : chart.units ? 0 : p.value);
  const qty = p => (p.units ? qtyOf(p.units) : chart.units ? p.value : 0);
  const first = step === 'variant' ? (by === 'memory' ? 'Memory' : 'Colour') : LEVEL_COL[level] || (m.drill === 'list' ? ({ color: 'Colour', memory: 'Memory' }[m.id] || 'Name') : 'Item');
  const tq = all.reduce((n, p) => n + qty(p), 0), ta = all.reduce((n, p) => n + amt(p), 0);
  return (
    <View>
      {!!chart.modes && !depth && (
        <View style={[st.modeRow, { margin: 8 }]}>
          <Dropdown inline value={m.id} options={chart.modes.map(x => ({ id: x.id, label: x.label }))} onSelect={onMode} />
        </View>
      )}
      {depth > 0 && (
        <View style={{ paddingHorizontal: 8 }}>
          <TouchableOpacity onPress={back} style={st.backRow} accessibilityRole="button">
            <Text style={st.backT}>‹ Back{backTo ? ` to ${backTo}` : ''}</Text>
          </TouchableOpacity>
          <Text style={st.drillTitle}>{shown.join(' › ')} – {unitsText(tq)}</Text>
          {step === 'variant' && (
            <View style={st.drillSeg}>
              <Segmented value={by} options={[{ id: 'color', label: 'Colour' }, { id: 'memory', label: 'Memory' }]} onSelect={v => { setBy(v); setPick(null); }} />
            </View>
          )}
        </View>
      )}
      <View style={[st.tr, st.th]}>
        <Text style={[st.thT, { flex: 1 }]}>{first}</Text>
        <Text style={[st.thT, { width: 60, textAlign: 'right' }]}>Qty</Text>
        <Text style={[st.thT, { width: 120, textAlign: 'right' }]}>Amount</Text>
        <View style={{ width: 22 }} />
      </View>
      {all.length ? all.map((p, k) => {
        const isPick = !canOpen && pick === p.label;
        return (
          <View key={p.label}>
            <TouchableOpacity accessibilityRole="button" disabled={!m.drill || !p.units}
              onPress={() => (canOpen ? open(p.label) : setPick(isPick ? null : p.label))}
              style={[st.tr, { alignItems: 'center' }, k % 2 ? st.alt : null, isPick && { backgroundColor: '#E2F1EB' }]}>
              <Text style={[st.td, { flex: 1 }]} numberOfLines={2}>{p.label}</Text>
              <Text style={[st.td, { width: 60, textAlign: 'right' }]}>{qty(p)}</Text>
              <Text style={[st.td, { width: 120, textAlign: 'right' }]}>₹ {money(amt(p))}</Text>
              <Text style={{ width: 22, textAlign: 'center', color: '#0E5A3C', fontSize: 20, fontWeight: '700' }}>{m.drill && p.units ? (canOpen ? '›' : isPick ? '▾' : '▸') : ''}</Text>
            </TouchableOpacity>
            {isPick && <ImeiList title={[...shown, p.label].join(' · ')} units={p.units} onClose={() => setPick(null)} />}
          </View>
        );
      }) : <Text style={[s.mute, { padding: 10 }]}>Nothing in this period.</Text>}
      <View style={[st.tr, st.total]}>
        <Text style={[st.td, { flex: 1, fontWeight: '800', color: G.green }]}>Total</Text>
        <Text style={[st.td, { width: 60, textAlign: 'right', fontWeight: '800', color: G.green }]}>{tq}</Text>
        <Text style={[st.td, { width: 120, textAlign: 'right', fontWeight: '800', color: G.green }]}>₹ {money(ta)}</Text>
        <View style={{ width: 22 }} />
      </View>
    </View>
  );
}
// "Items in stock" (Yamuna, 2026-12-13): one collapsible section per category (Phones, TVs, Accessories), each with
// its own columns. Inside: Brand (light green, qty + stock value) -> Model (light grey, no brand repeated) -> each stock
// record (white). Search above (no sort: biggest stock value first). Value = selling price x qty.
// Print and Excel use the same sections (reports.js).
const COL_W = { 'Brand / Model': 150, Qty: 46, 'Stock value': 112, Colour: 100, Memory: 90, RAM: 70, 'IMEI 1': 150, 'IMEI 2 / Serial No': 160,
  Inch: 80, 'Serial No': 150, Type: 120 };
// main columns: Brand / Model | Qty | Stock value (fit the screen). Under an open model, its stock records in a small
// table of their own with the section's detail columns (+ Qty, Stock value), which scrolls sideways (Yamuna, 2026-12-13)
function StockSection({ sec }) {
  // everything starts closed (Yamuna, 2026-12-13): only the category row shows; tap it for its brands, a brand for its
  // models, a model for its stock records
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState({}); // open brand / model rows ('b:Vivo', 'm:Vivo|Vivo Y39')
  const flip = k => setOpened(o => ({ ...o, [k]: !o[k] }));
  const detail = [...sec.detail, { label: 'Qty', num: 1 }, { label: 'Stock value', num: 2 }];
  const dw = c => COL_W[c.label] || 100;
  const main = (label, qn, v, textStyle) => [
    <Text key="l" numberOfLines={2} style={[st.td, { flex: 1 }, textStyle]}>{label}</Text>,
    <Text key="q" style={[st.td, { width: 54, textAlign: 'right' }, textStyle]}>{qn}</Text>,
    <Text key="v" style={[st.td, { width: 124, textAlign: 'right' }, textStyle]}>₹ {money(v)}</Text>,
  ];
  // a brand / model row: tap to close or open what is under it (▾ open, ▸ closed)
  const groupRow = (key, label, qn, v, rowStyle, textStyle) => (
    <TouchableOpacity onPress={() => flip(key)} accessibilityRole="button" accessibilityLabel={`${opened[key] ? 'Close' : 'Open'} ${label}`}
      style={[st.tr, { alignItems: 'center' }, rowStyle]}>
      {main(`${opened[key] ? '▾' : '▸'}  ${label}`, qn, v, textStyle)}
    </TouchableOpacity>
  );
  const items = list => (
    <ScrollView horizontal showsHorizontalScrollIndicator style={st.detailBox}>
      <View>
        <View style={[st.tr, st.detailHead]}>
          {detail.map(c => <Text key={c.label} style={[st.thT, { width: dw(c), textAlign: c.num ? 'right' : 'left' }]}>{titleCase(c.label)}</Text>)}
        </View>
        {list.map((x, k) => {
          const vals = [...stockCells(x), String(Number(x.qty) || 0), `₹ ${money((Number(x.price) || 0) * (Number(x.qty) || 0))}`];
          return (
            <View key={k} style={[st.tr, st.gItem]}>
              {detail.map((c, i) => (
                <Text key={c.label} numberOfLines={2} style={[st.td, { width: dw(c), textAlign: c.num ? 'right' : 'left' }, /IMEI|Serial/.test(c.label) && vals[i] ? st.gCode : null]}>
                  {vals[i] || '-'}
                </Text>
              ))}
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
  return (
    <View style={st.secBox}>
      <TouchableOpacity onPress={() => setOpen(o => !o)} style={st.secHead} accessibilityRole="button" accessibilityLabel={`${open ? 'Close' : 'Open'} ${sec.label}`}>
        <Text style={st.secArrow}>{open ? '▾' : '▸'}</Text>
        <Text style={st.secTitle}>{titleCase(sec.label)}</Text>
        <Text style={st.secSum}>{sec.q} {sec.q === 1 ? 'unit' : 'units'} · ₹ {money(sec.v)}</Text>
      </TouchableOpacity>
      {open && (
        <View>
          <View style={[st.tr, st.th]}>
            <Text style={[st.thT, { flex: 1 }]}>Brand / Model</Text>
            <Text style={[st.thT, { width: 54, textAlign: 'right' }]}>Qty</Text>
            <Text style={[st.thT, { width: 124, textAlign: 'right' }]}>Stock Value</Text>
          </View>
          {sec.groups.map(g => (
            <View key={g.brand}>
              {groupRow(`b:${g.brand}`, g.brand, g.q, g.v, st.gBrand, st.gBold)}
              {opened[`b:${g.brand}`] && g.models.map(m => (
                <View key={m.model}>
                  {groupRow(`m:${g.brand}|${m.model}`, m.model, m.q, m.v, st.gModel, st.gModelT)}
                  {opened[`m:${g.brand}|${m.model}`] && items(m.items)}
                </View>
              ))}
            </View>
          ))}
          <View style={[st.tr, st.total]}>{main(`${sec.label} total`, sec.q, sec.v, st.gTotal)}</View>
        </View>
      )}
    </View>
  );
}
function GroupedStock({ t }) {
  const [q, setQ] = useState('');
  const sections = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const items = t.sections.flatMap(sec => sec.groups.flatMap(g => g.models.flatMap(m => m.items))).filter(x =>
      !needle || [x.brand, x.name, x.subcategory, ...stockCells(x)].some(v => String(v || '').toLowerCase().includes(needle)));
    return stockSections(items); // brands and models: biggest stock value first (no sort combo, Yamuna 2026-12-13)
  }, [t.sections, q]);
  const tq = sections.reduce((n, x) => n + x.q, 0), tv = sections.reduce((n, x) => n + x.v, 0);
  return (
    <View>
      <View style={{ padding: 8 }}>
        <SearchBox value={q} onChangeText={setQ} autoCapitalize="none" placeholder="Search brand, model, colour, memory, IMEI or serial" />
      </View>
      {sections.length ? sections.map(sec => <StockSection key={sec.id} sec={sec} />)
        : <Text style={[s.mute, { padding: 10 }]}>{t.sections.length ? 'No stock matches.' : 'Nothing in stock.'}</Text>}
      <View style={[st.tr, st.total, { marginHorizontal: 8, marginBottom: 8, borderRadius: 8 }]}>
        <Text style={[st.td, { flex: 1 }, st.gTotal]}>Grand Total</Text>
        <Text style={[st.td, { width: 60, textAlign: 'right' }, st.gTotal]}>{tq}</Text>
        <Text style={[st.td, { width: 130, textAlign: 'right' }, st.gTotal]}>₹ {money(tv)}</Text>
      </View>
    </View>
  );
}

const drillable = chart => !!chart && (chart.drill || (chart.modes && chart.modes.some(x => x.drill)));

// one table: scrolls sideways on a small screen; amounts right-aligned; the total row in green
function ReportTable({ t }) {
  const w = c => (c.num ? (c.num === 2 ? 112 : 60) : 150);
  const grow = i => (i === 0 ? { flexGrow: 1 } : null); // the first column takes the spare width
  const row = (cells, key, style, bold) => (
    <View key={key} style={[st.tr, style]}>
      {cells.map((v, i) => (
        <Text key={i} numberOfLines={2}
          style={[st.td, { width: w(t.cols[i]), textAlign: t.cols[i].num ? 'right' : 'left' }, grow(i), bold && { fontWeight: '800', color: G.green }]}>
          {cellText(v, t.cols[i])}
        </Text>
      ))}
    </View>
  );
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ flexGrow: 1 }}>
      <View style={{ flexGrow: 1 }}>
        <View style={[st.tr, st.th]}>
          {t.cols.map((c, i) => <Text key={i} style={[st.thT, { width: w(c), textAlign: c.num ? 'right' : 'left' }, grow(i)]}>{titleCase(c.label)}</Text>)}
        </View>
        {t.rows.length ? t.rows.map((r, k) => row(r, k, k % 2 ? st.alt : null)) : <Text style={[s.mute, { padding: 10 }]}>Nothing in this period.</Text>}
        {!!t.total && row(t.total, 'total', st.total, true)}
      </View>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  actionBar: { flexDirection: 'row', paddingHorizontal: 13, paddingTop: 10, paddingBottom: 12, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: C.line },
  controls: { paddingTop: 14, paddingHorizontal: 14, paddingBottom: 4, borderWidth: 1, borderColor: C.line, borderRadius: 15, backgroundColor: '#fff', marginBottom: 13,
    shadowColor: C.ink, shadowOpacity: 0.04, shadowRadius: 11, shadowOffset: { width: 0, height: 7 }, elevation: 1 },
  secBox: { marginHorizontal: 8, marginBottom: 10, borderWidth: 1, borderColor: G.line, borderRadius: 8, overflow: 'hidden', backgroundColor: '#fff' },
  secHead: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#E2F1EB', paddingHorizontal: 10, paddingVertical: 10 },
  secArrow: { width: 20, color: '#0E5A3C', fontSize: 15, fontWeight: '700' },
  secTitle: { flex: 1, color: '#14213D', fontSize: 16, fontWeight: '800' },
  secSum: { color: '#1B7A3E', fontWeight: '700' },
  gBrand: { backgroundColor: '#DDF3E2', alignItems: 'center' },          // brand rows: light green
  gModel: { backgroundColor: '#F1F3F2', alignItems: 'center' },          // model rows: light grey
  gItem: { backgroundColor: '#fff', alignItems: 'center' },
  detailBox: { backgroundColor: '#fff', marginLeft: 26, borderLeftWidth: 2, borderColor: '#DDF3E2' },  // the stock records of a model
  detailHead: { backgroundColor: '#FAFBFA' },              // stock records: white
  gBold: { fontWeight: '800', color: G.ink },
  gModelT: { fontWeight: '700', color: G.ink, paddingLeft: 18 },
  gCode: { fontVariant: ['tabular-nums'], color: G.ink },
  gTotal: { fontWeight: '800', color: G.green },
  head: { backgroundColor: G.head, borderRadius: 10, padding: 12, marginBottom: 10 },
  title: { fontSize: 18, fontWeight: '800', color: G.ink },
  sub: { color: G.mute, marginTop: 2 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginBottom: 4 },
  tr: { flexDirection: 'row', borderBottomWidth: 1, borderColor: G.line },
  th: { backgroundColor: '#F3F7F5' },
  thT: { paddingHorizontal: 8, paddingVertical: 8, fontWeight: '700', color: G.ink, fontSize: 13 },
  td: { paddingHorizontal: 8, paddingVertical: 7, color: G.ink, fontSize: 13 },
  alt: { backgroundColor: '#FAFCFB' },
  total: { backgroundColor: G.greenBg },
  note: { color: G.mute, fontSize: 12, marginTop: 6 },
  viewBtn: { paddingHorizontal: 8, paddingVertical: 4 },
  backRow: { alignSelf: 'flex-start', paddingVertical: 6, paddingHorizontal: 4 },
  backT: { color: C.btn, fontWeight: '700', fontSize: 15 },
  drillTitle: { color: G.ink, fontSize: 17, fontWeight: '800', marginTop: 4, marginHorizontal: 4 },
  drillSeg: { marginTop: 10, marginHorizontal: 4 },
  drillHint: { color: G.mute, fontSize: 12, textAlign: 'center', marginBottom: 6 },
  imeiBox: { borderWidth: 1, borderColor: G.line, borderRadius: 8, marginTop: 4, marginBottom: 8, backgroundColor: '#fff' },
  imeiHead: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#E2F1EB', paddingVertical: 8, paddingHorizontal: 10, borderTopLeftRadius: 8, borderTopRightRadius: 8 },
  imeiTitle: { flex: 1, color: '#14213D', fontWeight: '800', fontSize: 14 },
  imeiX: { color: '#0E5A3C', fontSize: 16, fontWeight: '700' },
  imeiRow: { flexDirection: 'row', paddingVertical: 8, paddingHorizontal: 10, borderTopWidth: 1, borderColor: G.line },
  imeiName: { color: G.ink, fontWeight: '700', fontSize: 14 },
  imeiSub: { color: G.mute, fontSize: 12, marginTop: 1 },
  imeiCode: { color: G.ink, fontSize: 13, marginTop: 2, fontVariant: ['tabular-nums'] },
  imeiQty: { color: '#1B7A3E', fontWeight: '700', fontSize: 13, marginLeft: 8 },
  modeRow: { paddingHorizontal: 12, paddingTop: 12, alignItems: 'flex-end' },
  amtRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: G.greenBg,
    marginHorizontal: 12, marginBottom: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8 },
  amtL: { color: G.ink, fontWeight: '700', fontSize: 14 },
  amtV: { color: G.green, fontWeight: '800', fontSize: 16 },
});
