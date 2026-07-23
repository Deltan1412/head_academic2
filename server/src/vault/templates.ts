// Templates: named markdown notes, stored as vault/templates/<type>/<slug>.md with a
// `name:` frontmatter and a freeform body. Two types, same file format, different jobs:
//
//   content — WHAT gets built: structure, level, extra requirements. Folded into the
//             agent's prompt by renderTemplate(), so every course in that chat follows it.
//   design  — HOW the deck LOOKS: palette, layout, text budget. Applied at Gamma-send time.
//
// One of each can be active per chat, picked from the + menu in the composer.
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';

export type TemplateType = 'content' | 'design';
export const TEMPLATE_TYPES: TemplateType[] = ['content', 'design'];
export const isTemplateType = (v: unknown): v is TemplateType =>
  TEMPLATE_TYPES.includes(v as TemplateType);

const dirFor = (type: TemplateType) => path.join(config.vaultDir, 'templates', type);

export interface TemplateSummary {
  slug: string;
  name: string;
}
export interface Template extends TemplateSummary {
  body: string; // freeform markdown, without the frontmatter block
  theme?: string; // designs only: a Gamma theme name to ask for, if the note names one
  gamma?: string; // designs only: URL/id of a deck the teacher built in Gamma, remixed as the template
}

function frontmatter(raw: string): string {
  const m = raw.match(/^---\n([\s\S]*?)\n---/);
  return m ? m[1] : '';
}
function stripFrontmatter(raw: string): string {
  return raw.replace(/^---\n[\s\S]*?\n---\n?/, '').trim();
}
function field(raw: string, key: string): string {
  const m = frontmatter(raw).match(new RegExp(`^${key}:\\s*(.+)$`, 'm'));
  return m ? m[1].trim() : '';
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

async function list(dir: string): Promise<TemplateSummary[]> {
  let files: string[];
  try {
    files = (await fs.readdir(dir)).filter((f) => f.endsWith('.md'));
  } catch {
    return [];
  }
  const out: TemplateSummary[] = [];
  for (const f of files) {
    const raw = await fs.readFile(path.join(dir, f), 'utf8').catch(() => '');
    const slug = f.replace(/\.md$/, '');
    out.push({ slug, name: field(raw, 'name') || slug });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

async function read(dir: string, slug: string): Promise<Template | null> {
  const raw = await fs.readFile(path.join(dir, `${slug}.md`), 'utf8').catch(() => null);
  if (raw === null) return null;
  return {
    slug,
    name: field(raw, 'name') || slug,
    body: stripFrontmatter(raw),
    theme: field(raw, 'theme'),
    gamma: field(raw, 'gamma'),
  };
}

// Create or overwrite. Slug derives from the name (stable, so re-saving the same name
// edits in place rather than piling up duplicates).
async function save(dir: string, name: string, body: string): Promise<TemplateSummary> {
  const clean = name.trim();
  const slug = slugify(clean);
  if (!slug) throw new Error('name must contain letters or numbers');
  await fs.mkdir(dir, { recursive: true });
  // Keep theme/gamma lines an uploaded file already carried.
  const theme = field(body, 'theme');
  const gamma = field(body, 'gamma');
  const head = `---\nname: ${clean}\n${theme ? `theme: ${theme}\n` : ''}${gamma ? `gamma: ${gamma}\n` : ''}---`;
  const file = `${head}\n\n${stripFrontmatter(body.trim() || body)}\n`;
  await fs.writeFile(path.join(dir, `${slug}.md`), file, 'utf8');
  return { slug, name: clean };
}

// ponytail: .md only for now — .pptx/.pdf intake would land here as a converter that
// writes the same .md, nothing downstream needs to change.
export const listTemplates = (type: TemplateType) => list(dirFor(type));
export const readTemplate = (type: TemplateType, slug: string) => read(dirFor(type), slug);
export const saveTemplate = (type: TemplateType, name: string, body: string) =>
  save(dirFor(type), name, body);

// The block folded into the agent's prompt when a content template is active for the chat.
export async function renderTemplate(slug: string): Promise<string> {
  const t = await readTemplate('content', slug);
  if (!t) return '';
  return `Profile: ${t.name}\n\n${t.body}`;
}
