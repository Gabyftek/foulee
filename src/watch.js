// La montre reliée à un compte : COROS, Garmin ou Intervals.icu, une seule à la fois.
import * as coros from './coros.js';
import * as garmin from './garmin.js';
import * as icu from './icu.js';

const SOURCES = {
  coros: { mod: coros, brand: 'COROS' },
  garmin: { mod: garmin, brand: 'Garmin' },
  icu: { mod: icu, brand: 'Intervals.icu' },
};
export async function link(env, uid) {
  for (const [table, s] of Object.entries(SOURCES)) {
    const row = await env.DB.prepare(`SELECT synced, full, error FROM ${table} WHERE user_id=?`).bind(uid).first();
    if (row) return { ...s, ...row };
  }
  return null;
}
