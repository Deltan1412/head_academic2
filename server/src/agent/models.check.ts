// Self-check for checkAuth(): npx tsx src/agent/models.check.ts
// Points HOME at a temp dir (os.homedir() follows $HOME on POSIX) and writes the four
// credential shapes that matter. Nothing here touches the network.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const home = await mkdtemp(path.join(tmpdir(), 'ha-auth-'));
process.env.HOME = home;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
const { checkAuth } = await import('./models.js');

const write = (body: unknown) =>
  writeFile(path.join(home, '.claude', '.credentials.json'), JSON.stringify(body));
await mkdir(path.join(home, '.claude'));

assert.equal(await checkAuth(), false, 'no credentials file -> logged out');

await write({ claudeAiOauth: { refreshToken: 'x', refreshTokenExpiresAt: Date.now() + 86_400_000 } });
assert.equal(await checkAuth(), true, 'unexpired refresh token -> logged in');

await write({ claudeAiOauth: { refreshToken: 'x', refreshTokenExpiresAt: Date.now() - 1 } });
assert.equal(await checkAuth(), false, 'expired refresh token -> logged out');

await write({ mcpOAuth: {} }); // logged out of Claude, other OAuth entries still present
assert.equal(await checkAuth(), false, 'no claudeAiOauth block -> logged out');

process.env.CLAUDE_CODE_OAUTH_TOKEN = 'tok';
assert.equal(await checkAuth(), true, 'env token wins over the file');

await rm(home, { recursive: true, force: true });
console.log('models.check: ok');
