// Output templates ("profiles"): a named markdown note bundling whatever the teacher
// wants a course built to — structure, level, extra requirements, slide-design style.
// Stored as vault/templates/<slug>.md with a `name:` frontmatter and a freeform body.
// One template can be active per session; when it is, renderTemplate() folds it into
// the agent's prompt so every course/lesson in that chat follows it.
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';

const TEMPLATES_DIR = path.join(config.vaultDir, 'templates');

export interface TemplateSummary {
  slug: string;
  name: string;
}
export interface Template extends TemplateSummary {
  body: string; // freeform markdown, without the frontmatter block
}

function frontmatter(raw: string): string {
  const m = raw.match(/^---\n([\s\S]*?)\n---/);
  return m ? m[1] : '';
}
function stripFrontmatter(raw: string): string {
  return raw.replace(/^---\n[\s\S]*?\n---\n?/, '').trim();
}
function nameField(raw: string): string {
  const m = frontmatter(raw).match(/^name:\s*(.+)$/m);
  return m ? m[1].trim() : '';
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export async function listTemplates(): Promise<TemplateSummary[]> {
  let files: string[];
  try {
    files = (await fs.readdir(TEMPLATES_DIR)).filter((f) => f.endsWith('.md'));
  } catch {
    return [];
  }
  const out: TemplateSummary[] = [];
  for (const f of files) {
    const raw = await fs.readFile(path.join(TEMPLATES_DIR, f), 'utf8').catch(() => '');
    const slug = f.replace(/\.md$/, '');
    out.push({ slug, name: nameField(raw) || slug });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function readTemplate(slug: string): Promise<Template | null> {
  const raw = await fs.readFile(path.join(TEMPLATES_DIR, `${slug}.md`), 'utf8').catch(() => null);
  if (raw === null) return null;
  return { slug, name: nameField(raw) || slug, body: stripFrontmatter(raw) };
}

// Create or overwrite a template. Slug derives from the name (stable, so re-saving
// the same name edits in place rather than piling up duplicates).
export async function saveTemplate(name: string, body: string): Promise<TemplateSummary> {
  const clean = name.trim();
  const slug = slugify(clean);
  if (!slug) throw new Error('template name must contain letters or numbers');
  await fs.mkdir(TEMPLATES_DIR, { recursive: true });
  const file = `---\nname: ${clean}\n---\n\n${stripFrontmatter(body.trim() || body)}\n`;
  await fs.writeFile(path.join(TEMPLATES_DIR, `${slug}.md`), file, 'utf8');
  return { slug, name: clean };
}

// The block folded into the agent's prompt when a template is active for the session.
export async function renderTemplate(slug: string): Promise<string> {
  const t = await readTemplate(slug);
  if (!t) return '';
  return `Profile: ${t.name}\n\n${t.body}`;
}
