import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { allShops } from '../db';
import { fmtInput, parseInput } from '../dt';
import { GSection, Tile, G } from '../InvoiceUI';
import { Btn, Chip, DateTimeField, Dropdown, s, C } from '../ui';
import { PERIODS, REPORTS, buildReport, cellText, periodRange, reportCsv, reportHtml } from '../reports';
import { printReport, saveCsv } from '../reportExport';
import PieChart from '../PieChart';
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
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      {/* which report */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 10 }}>
        {REPORTS.filter(r => !r.hidden).map(r => <Chip key={r.id} title={r.label} on={rep === r.id} onPress={() => setRep(r.id)} />)}
      </ScrollView>
      {/* shop and period */}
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

      {!!err && <Text style={{ color: C.warn, marginBottom: 10 }}>{err}</Text>}
      {busy && !data && <ActivityIndicator color={C.btn} style={{ marginVertical: 20 }} />}

      {data && (
        <View>
          <View style={st.head}>
            <Text style={st.title}>{data.title}</Text>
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
                {asTable ? <ReportTable t={t} />
                  : t.bars ? <BarChart bars={t.bars} fmt={v => `₹ ${money(v)}`} />
                  : <ChartView chart={t.chart} mode={pieMode[t.title]} onMode={m => setPieMode(v => ({ ...v, [t.title]: m }))} />}
              </GSection>
            );
          })}
          {data.notes.map(n => <Text key={n} style={st.note}>{n}</Text>)}
          <View style={[s.row, { marginTop: 12 }]}>
            <Btn title="Print / Save PDF" onPress={doPrint} style={{ flex: 1, marginRight: 8 }} />
            <Btn title="Download Excel" kind="ghost" onPress={doCsv} style={{ flex: 1 }} />
          </View>
        </View>
      )}
    </ScrollView>
  );
}

// a pie chart; with modes (In stock | Sold | All) a combo above it chooses which values it shows,
// and the mode's total amount is shown under the pie
function ChartView({ chart, mode, onMode }) {
  const fmt = chart.units ? v => `${v} ${v === 1 ? 'unit' : 'units'}` : v => `₹ ${money(v)}`;
  const m = chart.modes ? chart.modes.find(x => x.id === mode) || chart.modes[0] : chart;
  return (
    <View>
      {!!chart.modes && (
        <View style={st.modeRow}>
          <Dropdown inline value={m.id} options={chart.modes.map(x => ({ id: x.id, label: x.label }))} onSelect={onMode} />
        </View>
      )}
      <PieChart parts={m.parts} centerLabel={m.center} fmt={fmt} />
      {m.amount != null && (
        <View style={st.amtRow}>
          <Text style={st.amtL}>{m.amountLabel || 'Total amount'}</Text>
          <Text style={st.amtV}>₹ {money(m.amount)}</Text>
        </View>
      )}
    </View>
  );
}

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
          {t.cols.map((c, i) => <Text key={i} style={[st.thT, { width: w(c), textAlign: c.num ? 'right' : 'left' }, grow(i)]}>{c.label}</Text>)}
        </View>
        {t.rows.length ? t.rows.map((r, k) => row(r, k, k % 2 ? st.alt : null)) : <Text style={[s.mute, { padding: 10 }]}>Nothing in this period.</Text>}
        {!!t.total && row(t.total, 'total', st.total, true)}
      </View>
    </ScrollView>
  );
}

const st = StyleSheet.create({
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
  modeRow: { paddingHorizontal: 12, paddingTop: 12, alignItems: 'flex-end' },
  amtRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: G.greenBg,
    marginHorizontal: 12, marginBottom: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8 },
  amtL: { color: G.ink, fontWeight: '700', fontSize: 14 },
  amtV: { color: G.green, fontWeight: '800', fontSize: 16 },
});
