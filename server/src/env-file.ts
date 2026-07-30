// Write a variable into server/.env and into the live process.
// Two effects on purpose: process.env makes it take effect now (config.ts reads env
// lazily), the file makes it survive a restart (config.ts calls loadEnvFile at boot).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const envPath = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), '.env');

// Replace the KEY= line if present, append it if not, drop it when value is null.
export function upsertEnvText(text: string, key: string, value: string | null): string {
  const line = new RegExp(`^${key}=.*$`, 'm');
  if (value === null) return text.replace(line, '').replace(/\n{3,}/g, '\n\n');
  if (line.test(text)) return text.replace(line, `${key}=${value}`);
  return `${text.replace(/\n*$/, '')}\n${key}=${value}\n`;
}

export async function upsertEnv(key: string, value: string | null): Promise<void> {
  const existing = await fs.readFile(envPath, 'utf8').catch(() => '');
  await fs.writeFile(envPath, upsertEnvText(existing, key, value), 'utf8');
  if (value === null) delete process.env[key];
  else process.env[key] = value;
}
