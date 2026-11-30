import { body, json, scriptFailure, sheet } from '../_lib/core.js';
import { requireAdmin } from '../_lib/guard.js';

export async function GET(request) {
  const g = await requireAdmin(request); if (g.error) return g.error;
  try { return json(await sheet('listStudents')); }
  catch (e) { const f = scriptFailure(e); return json({ error: f.error }, f.status); }
}

/** POST { email } removes that Gmail from Students. Other students stay. */
export async function POST(request) {
  const g = await requireAdmin(request); if (g.error) return g.error;
  const b = await body(request);
  const email = String(b.email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) return json({ error: 'Missing the student email' }, 400);
  try { return json(await sheet('deleteStudent', { email })); }
  catch (e) { const f = scriptFailure(e); return json({ error: f.error }, f.status); }
}
