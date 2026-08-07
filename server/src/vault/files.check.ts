// npx tsx src/vault/files.check.ts
// isInVault() is the second line of defence on the built-in Read tool (the first is the
// system prompt, which a determined prompt could talk past). A sibling folder like
// vault-evil/ shares the vault's path prefix, so a bare startsWith would let it through.
import assert from 'node:assert/strict';
import path from 'node:path';
import { isInVault, vaultAbs } from './files.js';
import { config } from '../config.js';

const VAULT = path.resolve(config.vaultDir);

assert.ok(isInVault(VAULT));
assert.ok(isInVault(path.join(VAULT, 'uploads/deck.pdf')));
assert.ok(!isInVault('/etc/hostname'));
assert.ok(!isInVault(VAULT + '-evil/secrets.pdf')); // shares the prefix, is not the vault
assert.ok(!isInVault(path.join(VAULT, '../../etc/passwd'))); // resolved before comparing

// vaultAbs is what the prompt hands the model; it must never produce a path isInVault rejects.
assert.equal(vaultAbs('uploads/x.pdf'), path.join(VAULT, 'uploads/x.pdf'));
assert.equal(vaultAbs('/uploads/x.pdf'), path.join(VAULT, 'uploads/x.pdf')); // leading slash is vault-relative
assert.throws(() => vaultAbs('../outside.pdf'), /escapes the vault/);

console.log('files.check ok');
