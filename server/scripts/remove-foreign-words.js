// Removes words written in another language from a language's dictionary.
// Dry run by default:  node server/scripts/remove-foreign-words.js
// Apply (after a backup is written): node server/scripts/remove-foreign-words.js --apply
// A word belongs to its entry's language when its script matches that language. Words that
// contain letters of another language's script are foreign to that dictionary.
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { loadEnvFile, buildConfig } from '../config.js';

export const SCRIPTS = {
  ta: /[஀-௿]/u,
  te: /[ఀ-౿]/u,
  kn: /[ಀ-೿]/u,
  ml: /[ഀ-ൿ]/u,
};

/** Rows whose word contains letters of a script other than their own language's script. */
export function findForeignWords(db) {
  const rows = db.prepare('SELECT id, lang, tamil, english, status FROM vocabulary ORDER BY lang, id').all();
  return rows.filter((r) => {
    const own = SCRIPTS[r.lang];
    if (!own) return false;
    return Object.entries(SCRIPTS).some(([code, re]) => code !== r.lang && re.test(r.tamil || ''));
  });
}

function main() {
  loadEnvFile();
  const cfg = buildConfig();
  const apply = process.argv.includes('--apply');
  const db = new DatabaseSync(cfg.databaseFile);
  const found = findForeignWords(db);
  const byLang = {};
  for (const r of found) byLang[r.lang] = (byLang[r.lang] || 0) + 1;
  console.log(`Foreign-script words found: ${found.length}`, byLang);
  for (const r of found.slice(0, 50)) console.log(`  #${r.id} [${r.lang}] ${r.tamil} = ${r.english} (${r.status})`);
  if (found.length > 50) console.log(`  … and ${found.length - 50} more`);
  if (!apply) { console.log('Dry run: nothing deleted. Run with --apply to delete these rows.'); db.close(); return; }
  const dir = path.join(cfg.root, 'data', 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, `before-foreign-cleanup-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  console.log(`Backup written to ${target}`);
  const del = db.prepare('DELETE FROM vocabulary WHERE id = ?');
  db.exec('BEGIN');
  try { for (const r of found) del.run(r.id); db.exec('COMMIT'); }
  catch (e) { db.exec('ROLLBACK'); throw e; }
  console.log(`Deleted ${found.length} foreign-language words. Restart the server so caches are rebuilt.`);
  db.close();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
