const crypto = require('crypto');

const same = (a, b) => {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

const sendError = (res, status, message) => res.status(status).json({ error: message });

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

async function fetchPaged(base, headers, table, order, maxRows) {
  const pageSize = 1000;
  const rows = [];
  let total = null;

  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const end = Math.min(offset + pageSize - 1, maxRows - 1);
    const response = await fetch(
      `${base}/rest/v1/${table}?select=*&order=${order}`,
      { headers: { ...headers, Prefer: 'count=exact', Range: `${offset}-${end}` } }
    );

    if (!response.ok) {
      const details = await response.text();
      throw new Error(`${table} query failed (${response.status}): ${details.slice(0, 220)}`);
    }

    const page = await response.json();
    if (!Array.isArray(page)) throw new Error(`Unexpected ${table} response`);
    rows.push(...page);

    const contentRange = response.headers.get('content-range') || '';
    const match = contentRange.match(/\/(\d+|\*)$/);
    if (match && match[1] !== '*') total = Number(match[1]);

    if (page.length < pageSize || (total !== null && rows.length >= total)) break;
  }

  return {
    rows,
    total: total === null ? rows.length : total,
    truncated: total !== null ? total > rows.length : rows.length >= maxRows,
  };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');

  if (req.method !== 'POST') return sendError(res, 405, 'Method not allowed');
  if (!process.env.ADMIN_PASSWORD) return sendError(res, 503, 'Admin password is not configured');
  if (!same(req.headers['x-admin-password'], process.env.ADMIN_PASSWORD)) {
    return sendError(res, 401, 'كلمة المرور غير صحيحة');
  }

  const { NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!NEXT_PUBLIC_SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return sendError(res, 503, 'إعدادات Supabase غير مكتملة');
  }

  const base = NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, '');
  const headers = {
    apikey: SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
  };
  const action = req.body?.action || 'read';

  const audit = async (name, detail) => {
    try {
      await fetch(`${base}/rest/v1/admin_audit`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ action: String(name).slice(0, 60), detail: detail && typeof detail === 'object' ? detail : {}, ip_address: clientIp(req) }),
      });
    } catch (e) { console.error('audit write failed:', e.message); }
  };

  try {
    // Records are never deleted. "archive" only flags a player profile as archived.
    if (action === 'archive') {
      const playerId = String(req.body?.playerId || '');
      if (!/^[\w-]{8,100}$/.test(playerId)) return sendError(res, 400, 'Invalid player id');
      const response = await fetch(`${base}/rest/v1/player_profiles?player_id=eq.${encodeURIComponent(playerId)}`, {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ archived: true }),
      });
      if (!response.ok) throw new Error('Supabase archive request failed');
      await audit('archive_player', { playerId });
      return res.status(200).json({ ok: true });
    }

    if (action === 'audit') {
      const name = String(req.body?.name || '').slice(0, 60);
      if (!/^(export_json|export_csv|view_profile|login)$/.test(name)) return sendError(res, 400, 'Unknown audit action');
      await audit(name, req.body?.detail);
      return res.status(202).json({ ok: true });
    }

    if (action !== 'read') return sendError(res, 400, 'Unknown action');

    await audit('login', {});

    const [sessionsResult, eventsResult, profilesResult, auditResult] = await Promise.all([
      fetchPaged(base, headers, 'game_sessions', 'last_seen_at.desc', 10000),
      fetchPaged(base, headers, 'player_events', 'occurred_at.desc', 20000),
      fetchPaged(base, headers, 'player_profiles', 'last_seen_at.desc', 10000),
      fetchPaged(base, headers, 'admin_audit', 'occurred_at.desc', 1000),
    ]);

    return res.status(200).json({
      sessions: sessionsResult.rows,
      events: eventsResult.rows,
      profiles: profilesResult.rows,
      audit: auditResult.rows,
      meta: {
        sessionsTotal: sessionsResult.total,
        eventsTotal: eventsResult.total,
        profilesTotal: profilesResult.total,
        auditTotal: auditResult.total,
        sessionsLoaded: sessionsResult.rows.length,
        eventsLoaded: eventsResult.rows.length,
        sessionsTruncated: sessionsResult.truncated,
        eventsTruncated: eventsResult.truncated,
        sessionsLimit: 10000,
        eventsLimit: 20000,
        fetchedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error('admin analytics request failed:', error.message);
    return sendError(res, 502, 'تعذر تحميل بيانات التحليلات. راجع إعدادات Supabase وسجلات Vercel.');
  }
};
