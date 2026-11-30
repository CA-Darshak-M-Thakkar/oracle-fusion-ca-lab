import { body, json, scriptFailure, sheet } from '../_lib/core.js';
import { requireAdmin } from '../_lib/guard.js';

/** POST { action: 'previewTest' | 'clearTest' }. Admin only. The sheet match is by email/name/batch, not row number. */
export async function POST(request) {
  const g = await requireAdmin(request); if (g.error) return g.error;
  const b = await body(request);
  try {
    if (b.action === 'previewTest') return json(await sheet('previewTestRows'));
    if (b.action === 'clearTest') return json(await sheet('clearTestRows'));
    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    const f = scriptFailure(e);
    return json({ error: f.error }, f.status);
  }
}
