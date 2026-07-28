// Every .md file under vault/courses/ as one flat list, each with a Gamma-readiness state.
// Ready means "this is slide-by-slide, it can go to Gamma as-is":
//   - the system marks it ready when the file is written slide-by-slide (## Slide N ...)
//   - she can override either way, and her call always wins (kept in vault/.materials.json)
// Deliberately reads the folder, not plan.json: courses written by hand — or before plan.json
// existed — still show up here.
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { allLessons, courseDir, getPlan } from './store.js';

const COURSES_DIR = path.join(config.vaultDir, 'courses');
const OVERRIDES_FILE = path.join(config.vaultDir, '.materials.json');
const SLIDE_HEADING = /^#{1,6}\s*slide\s*\d+/gim;
const MIN_SLIDES = 3; // below this it's notes or a plan, not a deck

export interface Material {
  id: string; // "<slug>/<name>", the key everything else uses
  slug: string;
  course: string; // course title, falling back to the slug
  name: string; // file name, e.g. "lesson-1.md"
  slides: number;
  chars: number;
  updatedAt: string;
  ready: boolean;
  readyBy: 'auto' | 'user' | null; // who decided; null when nothing marked it ready
  gammaUrl: string | null;
}

type Overrides = Record<string, boolean>;

async function readOverrides(): Promise<Overrides> {
  try {
    return JSON.parse(await fs.readFile(OVERRIDES_FILE, 'utf8')) as Overrides;
  } catch {
    return {}; // missing or corrupt -> fall back to auto-detection for everything
  }
}

export function materialId(slug: string, name: string): string {
  return `${slug}/${name}`;
}

// Her explicit call, or the slide-format check.
export async function setReady(slug: string, name: string, ready: boolean): Promise<void> {
  const overrides = await readOverrides();
  overrides[materialId(slug, name)] = ready;
  await fs.writeFile(OVERRIDES_FILE, JSON.stringify(overrides, null, 2), 'utf8');
}

// Drop the overrides for a deleted course (no `name`) or a single deleted file. Left behind,
// they'd silently resurrect as someone else's "ready" if that slug/index is ever reused.
export async function clearReady(slug: string, name?: string): Promise<void> {
  const overrides = await readOverrides();
  const drop = name ? [materialId(slug, name)] : Object.keys(overrides).filter((k) => k.startsWith(`${slug}/`));
  if (!drop.some((k) => k in overrides)) return;
  for (const k of drop) delete overrides[k];
  await fs.writeFile(OVERRIDES_FILE, JSON.stringify(overrides, null, 2), 'utf8');
}

export function countSlides(markdown: string): number {
  return markdown.match(SLIDE_HEADING)?.length ?? 0;
}

export async function listMaterials(): Promise<Material[]> {
  const overrides = await readOverrides();
  const slugs = await fs.readdir(COURSES_DIR).catch(() => [] as string[]);
  const materials: Material[] = [];

  for (const slug of slugs) {
    const dir = courseDir(slug);
    const names = (await fs.readdir(dir).catch(() => [] as string[])).filter((n) => n.endsWith('.md'));
    if (!names.length) continue;
    const plan = await getPlan(slug);

    for (const name of names) {
      const [content, stat] = await Promise.all([
        fs.readFile(path.join(dir, name), 'utf8').catch(() => ''),
        fs.stat(path.join(dir, name)),
      ]);
      const slides = countSlides(content);
      const override = overrides[materialId(slug, name)];
      const auto = slides >= MIN_SLIDES;
      // A lesson file carries its deck link in plan.json; course.md never has one.
      const index = Number(name.match(/^lesson-(\d+)\.md$/)?.[1]);
      const lesson = plan && allLessons(plan).find((l) => l.index === index);

      materials.push({
        id: materialId(slug, name),
        slug,
        course: plan?.title ?? slug,
        name,
        slides,
        chars: content.length,
        updatedAt: stat.mtime.toISOString(),
        ready: override ?? auto,
        readyBy: override !== undefined ? 'user' : auto ? 'auto' : null,
        gammaUrl: lesson?.gammaUrl ?? null,
      });
    }
  }

  materials.sort((a, b) => a.course.localeCompare(b.course) || a.name.localeCompare(b.name));
  return materials;
}
