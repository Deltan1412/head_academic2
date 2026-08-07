// Vault-scoped file access. Backs the agent's custom read_file/write_file/list_dir
// tools, so the agent has "full control of the folder" but cannot escape it.
// Every path is resolved and asserted to live inside the vault — a bare startsWith
// check would wrongly admit a sibling like `vault-evil/`, so we require an exact
// match or a real path separator boundary.
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';

const VAULT = path.resolve(config.vaultDir);

export class VaultScopeError extends Error {}

function resolveInVault(relPath: string): string {
  const clean = (relPath ?? '')
    .replace(/^[/\\]+/, '') // treat as vault-relative
    // The model often re-prefixes the vault root it was told paths are relative to, which used to
    // land in a nested vault/vault/ that loadMemory() never reads — silent memory loss, no error.
    .replace(/^vault[/\\]+/, '');
  const abs = path.resolve(VAULT, clean);
  if (abs !== VAULT && !abs.startsWith(VAULT + path.sep)) {
    throw new VaultScopeError(`path escapes the vault: ${relPath}`);
  }
  return abs;
}

// The absolute path of a vault-relative one, for the few things that need a real path:
// the built-in Read tool (which takes absolute paths) and the LibreOffice converter.
export function vaultAbs(relPath: string): string {
  return resolveInVault(relPath);
}

// True only for paths inside the vault. Backs the Read-tool guard in the runner.
export function isInVault(absPath: string): boolean {
  const abs = path.resolve(absPath);
  return abs === VAULT || abs.startsWith(VAULT + path.sep);
}

export async function readVaultFile(relPath: string): Promise<string> {
  return fs.readFile(resolveInVault(relPath), 'utf8');
}

export async function writeVaultFile(relPath: string, content: string): Promise<void> {
  const abs = resolveInVault(relPath);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, content, 'utf8');
}

// Attachments arrive as bytes, so they cannot go through writeVaultFile's utf8 path.
export async function writeVaultBinary(relPath: string, data: Buffer): Promise<void> {
  const abs = resolveInVault(relPath);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, data);
}

export interface DirEntry {
  name: string;
  type: 'file' | 'dir';
}

export async function listVaultDir(relPath = ''): Promise<DirEntry[]> {
  const abs = resolveInVault(relPath);
  const entries = await fs.readdir(abs, { withFileTypes: true });
  return entries
    .filter((e) => !e.name.startsWith('.')) // hide .sessions and dotfiles from the agent
    .map((e) => ({ name: e.name, type: e.isDirectory() ? ('dir' as const) : ('file' as const) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
