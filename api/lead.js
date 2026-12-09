// Vercel serverless function: receives the lander's lead form and emails it via Resend.
// Config lives in Vercel environment variables, never in this (public) repo:
//   RESEND_API_KEY  Resend API key
//   LEAD_TO         where lead notifications go (comma-separate for several)
//   LEAD_FROM       verified sender, e.g. "East Coast Leads <leads@yourdomain>"

const FIELDS = [
  ['name', 'Name'], ['phone', 'Mobile'], ['email', 'Email'], ['postcode', 'Postcode'],
  ['interest', 'Interested in'], ['bill', 'Quarterly bill'], ['owner', 'Owns property'],
  ['qualified', 'Qualified'], ['calc_bill', 'Calculator bill'], ['calc_saving_year', 'Calculator saving / yr'],
  ['utm_source', 'utm_source'], ['utm_medium', 'utm_medium'], ['utm_campaign', 'utm_campaign'],
  ['utm_content', 'utm_content'], ['utm_term', 'utm_term'], ['fbclid', 'fbclid'], ['landing_page', 'Landing page'],
];

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = v => (typeof v === 'string' ? v.trim().slice(0, 500) : '');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  let body = req.body || {};
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }

  // Honeypot: real people never see this field, bots fill it. Pretend success.
  if (clean(body.company_website)) return res.status(200).json({ ok: true });

  const d = {};
  for (const [k] of FIELDS) d[k] = clean(body[k]);

  const digits = d.phone.replace(/\D/g, '');
  if (d.name.length < 2 || digits.length < 8 || digits.length > 12) {
    return res.status(400).json({ ok: false, error: 'Missing name or phone' });
  }

  const { RESEND_API_KEY, LEAD_TO, LEAD_FROM } = process.env;
  if (!RESEND_API_KEY || !LEAD_TO) {
    console.error('lead: RESEND_API_KEY or LEAD_TO not set');
    return res.status(500).json({ ok: false, error: 'Email not configured' });
  }

  const hot = d.qualified === 'yes';
  const subject = `${hot ? '🔥 ' : ''}New solar lead: ${d.name} · ${d.bill || 'bill n/a'} · ${d.postcode || 'no postcode'}`;
  const rows = FIELDS.filter(([k]) => d[k]).map(([k, label]) => {
    let v = esc(d[k]);
    if (k === 'phone') v = `<a href="tel:${esc(digits)}">${v}</a>`;
    if (k === 'email') v = `<a href="mailto:${v}">${v}</a>`;
    return `<tr><td style="padding:6px 14px 6px 0;color:#5b6b7d;white-space:nowrap;vertical-align:top">${esc(label)}</td><td style="padding:6px 0;color:#0b1a2c;font-weight:600">${v}</td></tr>`;
  }).join('');
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5">
<p style="margin:0 0 4px;font-size:18px;font-weight:700;color:#0b1a2c">New lead from the solar landing page</p>
<p style="margin:0 0 14px;color:${hot ? '#3f7a12' : '#8a5a00'};font-weight:700">${hot ? 'Qualified: owns the property, bill $400+' : 'Needs review: renter or bill under $400'}</p>
<table style="border-collapse:collapse">${rows}</table>
<p style="margin:16px 0 0;color:#8796a8;font-size:12px">Received ${esc(new Date().toLocaleString('en-AU', { timeZone: 'Australia/Brisbane' }))} (Brisbane time)</p></div>`;
  const text = FIELDS.filter(([k]) => d[k]).map(([k, label]) => `${label}: ${d[k]}`).join('\n');

  const payload = {
    from: LEAD_FROM || 'East Coast Leads <onboarding@resend.dev>',
    to: LEAD_TO.split(',').map(s => s.trim()).filter(Boolean),
    subject, html, text,
  };
  if (d.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) payload.reply_to = d.email;

  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!r.ok) {
      console.error('lead: resend error', r.status, await r.text());
      return res.status(502).json({ ok: false, error: 'Email failed' });
    }
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('lead: resend request failed', err);
    return res.status(502).json({ ok: false, error: 'Email failed' });
  }
};
