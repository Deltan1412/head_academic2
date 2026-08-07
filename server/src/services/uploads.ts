// Teacher attachments: save the bytes under vault/uploads/, then hand the agent a path it
// can actually read.
//   .pdf / images — the model reads these natively with the built-in Read tool, content AND
//                   visual design, so there is nothing to convert.
//   .txt / .md    — plain text, read_file handles them.
//   .pptx / .docx — converted to PDF by LibreOffice so the design survives into the same
//                   native read. Without LibreOffice installed we unzip the text instead,
//                   which keeps the words and loses the look — the note says so.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { vaultAbs, writeVaultBinary, writeVaultFile } from '../vault/files.js';
import { log } from '../log.js';

const run = promisify(execFile);

const DIR = 'uploads';

// What the agent is told about one saved attachment.
export interface Upload {
  path: string; // vault-relative path to read, after any conversion
  name: string; // her original filename
  note: string; // one line telling the agent how to read it
  line: string; // the exact text the client appends to her message
}

export class UnsupportedUpload extends Error {}

type Kind = 'visual' | 'text' | 'office';

const KINDS: Record<string, Kind> = {
  '.pdf': 'visual',
  '.png': 'visual',
  '.jpg': 'visual',
  '.jpeg': 'visual',
  '.gif': 'visual',
  '.webp': 'visual',
  '.txt': 'text',
  '.md': 'text',
  '.pptx': 'office',
  '.docx': 'office',
};

export function kindOf(filename: string): Kind | null {
  return KINDS[path.extname(filename).toLowerCase()] ?? null;
}

// Keep the extension (the converters and Read both dispatch on it), tame everything else,
// and stamp the name so two uploads of "deck.pptx" don't overwrite each other.
export function safeName(filename: string, stamp: number): string {
  const base = path.basename(filename).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+/, '');
  return `${stamp}-${base || 'file'}`;
}

// XML -> readable text: paragraph tags become newlines, every other tag disappears.
// ponytail: entity handling is the five predefined XML entities, which is all the Office
// formats emit; numeric escapes would need a real parser.
export function stripOfficeXml(xml: string): string {
  return xml
    .replace(/<\/(a:p|w:p)>/g, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// LibreOffice, if it is installed. Returns the produced .pdf path or null if it isn't.
async function officeToPdf(absSource: string): Promise<string | null> {
  const outDir = path.dirname(absSource);
  for (const bin of ['soffice', 'libreoffice']) {
    try {
      await run(bin, ['--headless', '--convert-to', 'pdf', '--outdir', outDir, absSource], {
        timeout: 120_000,
      });
      return absSource.replace(/\.[^.]+$/, '.pdf');
    } catch (err: any) {
      if (err?.code === 'ENOENT') continue; // try the other name, then fall back
      throw err;
    }
  }
  return null;
}

// The words out of a .pptx/.docx with no LibreOffice: unzip the slide/document XML.
// ponytail: entries come out in archive order, which is authoring order for every deck we
// have seen but is not guaranteed — if slides land shuffled, sort by the slideN number.
async function officeToText(absSource: string): Promise<string> {
  const inner = absSource.endsWith('.docx') ? 'word/document.xml' : 'ppt/slides/slide*.xml';
  const { stdout } = await run('unzip', ['-p', absSource, inner], { maxBuffer: 32 * 1024 * 1024 });
  return stripOfficeXml(stdout);
}

// Save one attachment and return where the agent should look. Throws UnsupportedUpload for
// anything we cannot make readable, so the route can answer 415 instead of storing junk.
export async function saveUpload(filename: string, bytes: Buffer): Promise<Upload> {
  const found = await locate(filename, bytes);
  return { ...found, line: attachmentLine(found) };
}

async function locate(filename: string, bytes: Buffer): Promise<Omit<Upload, 'line'>> {
  const kind = kindOf(filename);
  if (!kind) throw new UnsupportedUpload(`cannot read ${path.extname(filename) || 'that file type'}`);

  const name = path.basename(filename);
  const stored = `${DIR}/${safeName(filename, Date.now())}`;
  await writeVaultBinary(stored, bytes);

  if (kind === 'visual') {
    return { path: stored, name, note: `read it with the Read tool (you will see the pages as they look)` };
  }
  if (kind === 'text') {
    return { path: stored, name, note: 'read it with read_file' };
  }

  const pdf = await officeToPdf(vaultAbs(stored)).catch((err) => {
    log('upload_convert_error', { name, message: err?.message ?? String(err) });
    return null;
  });
  if (pdf) {
    const rel = `${DIR}/${path.basename(pdf)}`;
    log('upload', { name, stored, converted: rel, via: 'libreoffice' });
    return { path: rel, name, note: 'read the converted PDF with the Read tool (its design is intact)' };
  }

  const text = await officeToText(vaultAbs(stored));
  const rel = stored.replace(/\.[^.]+$/, '.md');
  await writeVaultFile(rel, text);
  log('upload', { name, stored, converted: rel, via: 'unzip', chars: text.length });
  return {
    path: rel,
    name,
    note:
      'read it with read_file — this is TEXT ONLY: LibreOffice is not installed on this machine, ' +
      'so the original design (colours, layout, fonts) could not be captured. Say so if she asks ' +
      'about the look',
  };
}

// The line appended to her message, so the attachment survives reload, branching and edits
// the same way the rest of the message text does. Built here, not in the client, so the agent
// only ever reads one wording — the same one prompt.ts teaches it to expect.
export function attachmentLine(u: Omit<Upload, 'line'>): string {
  return `[attached: ${u.name} → ${u.path} — ${u.note}]`;
}
