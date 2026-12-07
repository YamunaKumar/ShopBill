// ShopBill: GSTIN details (legal name, trade name, address, state, status) for the shop set-up screen.
// Runs in Supabase (Edge Function "gst-lookup") so the GST service's API key never goes into the app.
//
// Set up once in Supabase > Edge Functions:
//   1. Deploy a new function > Via Editor, name it  gst-lookup , paste this file, Deploy.
//   2. Edge Functions > Secrets: add  GST_API_KEY = <the key from your GST lookup service>.
//      Optional  GST_API_URL : the service's address with {gstin} and {key} in it.
//      The default is gstincheck.co.in:  https://sheet.gstincheck.co.in/check/{key}/{gstin}
// Only signed-in users of the app can call it (Supabase checks the login token).
//
// Most GST services return the GST portal's own field names (lgnm, tradeNam, pradr.addr, sts ...), which this reads.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;

// first object found under the usual wrappers
function infoOf(j: any): any {
  for (const k of ['data', 'taxpayerInfo', 'result', 'gstinDetails', 'details']) {
    if (j && typeof j[k] === 'object' && j[k]) return infoOf(j[k]);
  }
  return j;
}
const txt = (v: unknown) => (v == null ? '' : String(v).trim());

function addressOf(info: any): { address: string; pincode: string; district: string } {
  const a = info?.pradr?.addr || info?.pradr || info?.address || {};
  if (typeof a === 'string') return { address: a, pincode: '', district: '' };
  const parts = [a.flno, a.bno, a.bnm, a.st, a.locality, a.loc, a.dst, a.city, a.stcd].map(txt).filter(Boolean);
  const pin = txt(a.pncd || a.pincode);
  const uniq = parts.filter((x, i) => parts.findIndex(y => y.toLowerCase() === x.toLowerCase()) === i);
  return { address: uniq.join(', ') + (pin ? ` - ${pin}` : ''), pincode: pin, district: txt(a.dst) };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return reply('ok');
  try {
    const { gstin: raw } = await req.json().catch(() => ({}));
    const gstin = txt(raw).toUpperCase();
    if (!GSTIN.test(gstin)) return reply({ error: 'Enter a valid 15-character GSTIN.' }, 400);
    const key = Deno.env.get('GST_API_KEY');
    if (!key) return reply({ error: 'GST lookup is not set up yet (GST_API_KEY missing in Supabase > Edge Functions > Secrets).' }, 500);
    const tpl = Deno.env.get('GST_API_URL') || 'https://sheet.gstincheck.co.in/check/{key}/{gstin}';
    const url = tpl.replace('{key}', encodeURIComponent(key)).replace('{gstin}', gstin);
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    const j = await res.json().catch(() => null);
    if (!res.ok || !j) return reply({ error: `GST service did not answer (${res.status}).` }, 502);
    if (/api_?key|credit|balance|quota/i.test(txt(j.errorCode) + ' ' + txt(j.message))) {
      // the service refused the key (wrong key, or no lookups left): a set-up problem, not a wrong GSTIN
      return reply({ error: `GST lookup service: ${txt(j.message) || txt(j.errorCode)} Check GST_API_KEY in Supabase > Edge Functions > Secrets, and the balance on the GST service.` }, 500);
    }
    if (j.flag === false || j.success === false || j.error) {
      return reply({ error: txt(j.message || j.error?.message || j.error) || 'GSTIN not found.' }, 404);
    }
    const info = infoOf(j);
    const legalName = txt(info.lgnm || info.legalName || info.legal_name);
    if (!legalName && !info.tradeNam) return reply({ error: 'GSTIN not found.' }, 404);
    const addr = addressOf(info);
    return reply({
      gstin,
      legalName,
      tradeName: txt(info.tradeNam || info.tradeName || info.trade_name),
      address: addr.address,
      pincode: addr.pincode,
      district: addr.district,
      stateCode: gstin.slice(0, 2),
      status: txt(info.sts || info.status),               // Active / Cancelled / Suspended
      type: txt(info.dty || info.ctb || info.taxpayerType), // Regular / Composition ...
      registeredOn: txt(info.rgdt || info.registrationDate),
    });
  } catch (e) {
    return reply({ error: String((e as Error)?.message || e) }, 500);
  }
});
