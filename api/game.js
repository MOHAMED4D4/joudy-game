const allowedEvents = new Set(['session_start','session_end','level_start','game_win','game_loss','score_update','control_click','tab_hidden','tab_visible','idle','js_error','device_details']);

// Real client IP from the hosting proxy headers. Handles "ip:port", "ip, ip" lists and [v6]:port.
function clientIp(req) {
  const raw = req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || '';
  const first = String(raw).split(',')[0].trim();
  if (!first) return null;
  const v6 = first.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (v6) return v6[1];
  const v4port = first.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/);
  if (v4port) return v4port[1];
  return first.slice(0, 64);
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control','no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!NEXT_PUBLIC_SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return res.status(503).json({ error: 'Analytics is not configured' });
  const body = req.body || {};
  if (!/^[\w-]{8,100}$/.test(body.playerId || '') || !/^[\w-]{8,100}$/.test(body.sessionId || '') || !allowedEvents.has(body.event)) return res.status(400).json({ error: 'Invalid event' });
  const data = body.data && typeof body.data === 'object' ? body.data : {};
  const safe = Object.fromEntries(Object.entries(data).filter(([k,v]) => ['device','browser','language','timezone','screen','orientation','dpr','loadMs','referrerHost','utmSource','level','score','durationMs','control','count','thresholdMs','message','manufacturer','model','osName','osVersion','browserVersion','deviceType','lastEvent','connectionType','downlinkMbps','rttMs','saveData','cpuCores','memoryGB','touchPoints','platform','colorDepth','viewport','cookiesEnabled','gpu','batteryLevel','batteryCharging'].includes(k) && ['string','number','boolean'].includes(typeof v)).map(([k,v]) => [k, typeof v === 'string' ? v.slice(0,160) : v]));
  const ip = clientIp(req);
  // Vercel edge geo headers (free, no lookup service).
  const geo = h => { const v = req.headers[h]; return v ? String(v).slice(0, 80) : null; };
  const country = geo('x-vercel-ip-country');
  const region = geo('x-vercel-ip-country-region');
  const city = geo('x-vercel-ip-city') ? decodeURIComponent(geo('x-vercel-ip-city')) : null;
  const ua = String(req.headers['user-agent'] || safe.userAgent || '').slice(0, 300) || null;
  const base = NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/,'');
  const headers = { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type':'application/json', Prefer:'return=minimal' };
  const now = new Date().toISOString();
  try {
    const session = await fetch(`${base}/rest/v1/game_sessions?on_conflict=session_id`, { method:'POST', headers:{...headers, Prefer:'resolution=merge-duplicates,return=minimal'}, body:JSON.stringify({ session_id:body.sessionId, player_id:body.playerId, last_seen_at:now, device:safe.device, browser:safe.browser, language:safe.language, timezone:safe.timezone, screen:safe.screen, orientation:safe.orientation, dpr:safe.dpr, referrer_host:safe.referrerHost, utm_source:safe.utmSource, load_ms:safe.loadMs, ip_address:ip, user_agent:ua, country, region, city, manufacturer:safe.manufacturer, model:safe.model, os_name:safe.osName, os_version:safe.osVersion, browser_version:safe.browserVersion, device_type:safe.deviceType }) });
    if (!session.ok) throw new Error(await session.text());
    const event = await fetch(`${base}/rest/v1/player_events`, { method:'POST', headers, body:JSON.stringify({ session_id:body.sessionId, player_id:body.playerId, event_type:body.event, payload:safe, occurred_at:body.at || now }) });
    if (!event.ok) throw new Error(await event.text());
    // Player profile: one row per persistent player id, last-known connection data. Never deleted.
    const profile = await fetch(`${base}/rest/v1/player_profiles?on_conflict=player_id`, { method:'POST', headers:{...headers, Prefer:'resolution=merge-duplicates,return=minimal'}, body:JSON.stringify({ player_id:body.playerId, last_seen_at:now, last_ip:ip, last_device:safe.device, last_browser:safe.browser, last_user_agent:ua, last_country:country, last_city:city }) });
    if (!profile.ok) throw new Error(await profile.text());
    return res.status(202).json({ ok:true });
  } catch (e) { console.error('telemetry insert failed', e.message); return res.status(502).json({ error:'Analytics write failed' }); }
};
