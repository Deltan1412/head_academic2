// App settings, persisted as a file in the vault (folder-as-state, no DB).
// Currently just the chosen Claude model. null = let the SDK choose.
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';

const FILE = path.join(config.vaultDir, '.settings.json');

export interface Settings {
  model: string | null;
}

export async function getSettings(): Promise<Settings> {
  try {
    const raw = JSON.parse(await fs.readFile(FILE, 'utf8')) as Partial<Settings>;
    return { model: raw.model ?? null };
  } catch {
    // No file yet — seed from the env default (MODEL=), else "SDK chooses".
    return { model: config.model ?? null };
  }
}

export async function setModel(model: string | null): Promise<Settings> {
  // 'default' is the SDK's "let me choose" row — store it as null.
  const normalized = model && model !== 'default' ? model : null;
  const settings: Settings = { model: normalized };
  await fs.mkdir(config.vaultDir, { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(settings, null, 2), 'utf8');
  return settings;
}

// The concrete model id to pass to query(), or undefined to omit (SDK default).
export async function resolveModel(): Promise<string | undefined> {
  const { model } = await getSettings();
  return model ?? undefined;
}
