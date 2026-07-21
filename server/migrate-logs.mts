// One-shot: split .logs/server.jsonl into <date>/<00|06|12|18>.jsonl by each line's ts.
import fs from 'node:fs';
import path from 'node:path';
import { logDir, bucketKey } from './src/log.js';

const old = path.join(logDir, 'server.jsonl');
if (!fs.existsSync(old)) { console.log('nothing to migrate'); process.exit(0); }

const lines = fs.readFileSync(old, 'utf8').split('\n').filter((l) => l.trim());
const buckets = new Map<string, string[]>();
let undated = 0;

for (const line of lines) {
  let key: string;
  try {
    const ts = new Date(JSON.parse(line).ts);
    if (isNaN(ts.getTime())) throw new Error('bad ts');
    key = bucketKey(ts);
  } catch {
    key = 'undated'; // keep unparseable lines rather than dropping them
    undated++;
  }
  (buckets.get(key) ?? buckets.set(key, []).get(key)!).push(line);
}

let written = 0;
for (const [key, rows] of [...buckets].sort()) {
  const file = path.join(logDir, `${key}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, rows.join('\n') + '\n');
  console.log(`  ${key}.jsonl  ${rows.length} lines`);
  written += rows.length;
}

if (written !== lines.length) { console.error(`FAIL: ${lines.length} in, ${written} out`); process.exit(1); }
fs.renameSync(old, old + '.migrated');
console.log(`OK: ${written} lines into ${buckets.size} buckets${undated ? ` (${undated} undated)` : ''}`);
console.log(`old log kept at ${path.basename(old)}.migrated`);
