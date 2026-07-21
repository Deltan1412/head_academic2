// Append-only JSONL debug log, bucketed by local date and 6-hour block:
//   vault/.logs/2026-07-20/00.jsonl   (00:00-05:59)
//   vault/.logs/2026-07-20/06.jsonl   (06:00-11:59)  12.jsonl, 18.jsonl
// One JSON object per line — tail it, grep it, or `jq` it:
//   tail -f vault/.logs/$(date +%F)/*.jsonl | jq
// Every HTTP call, chat turn, agent step, and outbound Gamma call lands here.
// Buckets are LOCAL time (the folder names are for a human browsing them); the `ts`
// field inside each line stays ISO-8601 UTC.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

export const logDir = path.join(config.vaultDir, '.logs');

const pad = (n: number) => String(n).padStart(2, '0');

// "2026-07-20/06" — the day folder plus its 6-hour block.
export function bucketKey(d: Date): string {
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `${day}/${pad(d.getHours() - (d.getHours() % 6))}`;
}

let current: { key: string; stream: fs.WriteStream } | null = null;

// Reopen only when the bucket rolls over, so the steady state is still one cached handle.
function streamFor(d: Date): fs.WriteStream {
  const key = bucketKey(d);
  if (current?.key === key) return current.stream;
  current?.stream.end();
  const file = path.join(logDir, `${key}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  current = { key, stream: fs.createWriteStream(file, { flags: 'a' }) };
  return current.stream;
}

export function log(event: string, data: Record<string, unknown> = {}): void {
  const now = new Date();
  streamFor(now).write(JSON.stringify({ ts: now.toISOString(), event, ...data }) + '\n');
}
