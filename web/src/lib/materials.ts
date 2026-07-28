// Merging the two halves of a course for the materials page.
//
// plan.json says what the course is meant to contain; the folder says what's actually
// written. Neither is authoritative on its own: a lesson can be planned with no file yet
// (status 'pending'), and a file can exist with no plan entry (course.md, or anything
// written by hand). The only link between them is the number in `lesson-<index>.md`.
import { allLessons, type CoursePlan, type LessonPlan, type Material } from './types';

export interface Row {
  key: string;
  lesson: LessonPlan | null; // the plan entry, if this lesson is planned
  material: Material | null; // the file on disk, if it's been written
}

export interface CourseGroup {
  slug: string;
  title: string;
  plan: CoursePlan | null; // null means a folder-only course: nothing structural to edit
  rows: Row[];
}

export const lessonFile = (index: number): string => `lesson-${index}.md`;

export function groupByCourse(materials: Material[], plans: CoursePlan[]): CourseGroup[] {
  const slugs = [...new Set([...plans.map((p) => p.slug), ...materials.map((m) => m.slug)])];
  return slugs
    .map((slug) => {
      const plan = plans.find((p) => p.slug === slug) ?? null;
      const files = materials.filter((m) => m.slug === slug);
      const lessons = plan ? [...allLessons(plan)].sort((a, b) => a.index - b.index) : [];
      const rows: Row[] = lessons.map((lesson) => ({
        key: lessonFile(lesson.index),
        lesson,
        material: files.find((f) => f.name === lessonFile(lesson.index)) ?? null,
      }));
      // Everything no lesson claims, listed after the planned ones.
      const claimed = new Set(lessons.map((l) => lessonFile(l.index)));
      for (const f of files) if (!claimed.has(f.name)) rows.push({ key: f.name, lesson: null, material: f });
      return { slug, title: plan?.title ?? files[0]?.course ?? slug, plan, rows };
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}

// The first message of a chat started from a course card, when the chat that made the course
// is gone. It carries the state the transcript would have carried — where generation got to,
// lesson by lesson — and points at the files for everything else, which the agent can read
// itself (that's what the lesson writer does). It also becomes the chat's title.
// Takes the group rather than the plan: a folder-only course (no plan.json) has no lessons
// and no status to report, but is just as worth talking about.
export function courseSeedMessage({ slug, title, plan }: CourseGroup): string {
  const lessons = plan ? [...allLessons(plan)].sort((a, b) => a.index - b.index) : [];
  const written = lessons.filter((l) => l.status === 'done').length;
  const decks = lessons.filter((l) => l.deckStatus === 'ready').length;

  const table = lessons.length
    ? [
        '| # | Lesson | Word type | Written | Deck |',
        '| --- | --- | --- | --- | --- |',
        ...lessons.map((l) =>
          `| ${l.index} | ${l.title} | ${l.wordType} | ${l.status} | ${
            l.gammaUrl ? `[${l.deckStatus}](${l.gammaUrl})` : l.deckStatus
          } |`,
        ),
      ].join('\n')
    : '_No lessons planned yet._';

  return [
    `Let's carry on with **${title}** — the chat it came from is gone, so here is where it stands.`,
    '',
    `- Folder: \`courses/${slug}/\``,
    ...(plan
      ? [
          `- Course status: ${plan.status}`,
          `- ${written} of ${lessons.length} lessons written, ${decks} decks ready`,
        ]
      : ['- No `plan.json` yet — the folder holds markdown only.']),
    '',
    table,
    '',
    `Read \`courses/${slug}/course.md\`${plan ? ` and \`courses/${slug}/plan.json\`` : ''} first, then tell me what's left and what you'd do next.`,
  ].join('\n');
}
