import { body, json, scriptFailure, sheet } from '../_lib/core.js';
import { requireAdmin } from '../_lib/guard.js';
export async function GET(request) {
  const g = await requireAdmin(request); if (g.error) return g.error;
  try { return json(await sheet('recentLogins', { limit: 40 })); } catch (e) { return json({ error: e.message }, 502); }
}

/** POST { action:'delete', time, email, name, batch, result, reason } | { action:'clearAll' } */
export async function POST(request) {
  const g = await requireAdmin(request); if (g.error) return g.error;
  const b = await body(request);
  try {
    if (b.action === 'delete') {
      const time = String(b.time || '').trim();
      const email = String(b.email || '').trim().toLowerCase();
      if (!time || !email) return json({ error: 'Missing the sign-in time or email' }, 400);
      const payload = { time, email };
      for (const key of ['name', 'batch', 'result', 'reason']) {
        if (b[key] != null) payload[key] = String(b[key]);
      }
      return json(await sheet('deleteLogRow', payload));
    }
    if (b.action === 'clearAll') return json(await sheet('clearLogs'));
    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    const f = scriptFailure(e);
    return json({ error: f.error }, f.status);
  }
}
