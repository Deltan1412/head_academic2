// Append-only JSONL debug log. One JSON object per line — tail it, grep it, or `jq` it:
//   tail -f vault/.logs/server.jsonl | jq
// Every HTTP call, chat turn, agent step, and outbound Gamma call lands here.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const LOG_FILE = path.join(config.vaultDir, '.logs', 'server.jsonl');
fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
const stream = fs.createWriteStream(LOG_FILE, { flags: 'a' });

export function log(event: string, data: Record<string, unknown> = {}): void {
  stream.write(JSON.stringify({ ts: new Date().toISOString(), event, ...data }) + '\n');
}

export const logFile = LOG_FILE;
