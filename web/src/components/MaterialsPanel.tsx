// The materials page (#/materials): one card per course, holding its lessons and their
// Gamma-readiness. Ready means "slide-by-slide, send it as-is" — the server marks that
// automatically from the slide headings, and she can override it here.
//
// Two sources, merged by slug: plan.json (what the course is *meant* to contain, lessons
// included) and the .md files actually on disk. Either can exist without the other, so a
// row is a planned lesson, a written lesson, or a loose file.
import { useEffect, useState } from 'react';
import { allLessons, type CoursePlan, type Material, type SessionSummary, type TemplateSummary } from '../lib/types';
import { courseSeedMessage, groupByCourse, type CourseGroup } from '../lib/materials';
import { MaterialViewer } from './MaterialViewer';
import { MaterialsCourse } from './MaterialsCourse';
import { DesignManager, DesignPicker } from './DesignPanel';
import * as api from '../api/materials';
import * as coursesApi from '../api/courses';
import * as sessionsApi from '../api/sessions';
import * as templatesApi from '../api/templates';

interface Props {
  onClose: () => void;
  sessions: SessionSummary[]; // to find the chat each course came from
  onOpenChat: (id: string) => void;
}

export function MaterialsPanel({ onClose, sessions, onOpenChat }: Props) {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [plans, setPlans] = useState<CoursePlan[]>([]);
  const [newCourse, setNewCourse] = useState<string | null>(null); // the name being typed, or closed
  const [busy, setBusy] = useState<string | null>(null); // material id mid-request
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Material | null>(null);
  const [designs, setDesigns] = useState<TemplateSummary[]>([]);
  const [selected, setSelected] = useState<string[]>([]); // material ids queued for Gamma
  const [modal, setModal] = useState<'none' | 'pick' | 'designs'>('none');

  const refresh = () =>
    Promise.all([
      api.listMaterials().then(setMaterials).catch(() => setMaterials([])),
      coursesApi.listCourses().then(setPlans).catch(() => setPlans([])),
    ]);
  const refreshDesigns = () =>
    templatesApi.listTemplates('design').then(setDesigns).catch(() => setDesigns([]));
  useEffect(() => {
    void refresh();
    void refreshDesigns();
  }, []);

  // Lesson writes run in the background with nothing streaming to this page, so while any
  // lesson is mid-write, re-read the plans to catch it landing. Stops as soon as none is.
  const writing = plans.some((p) => allLessons(p).some((l) => l.status === 'generating'));
  useEffect(() => {
    if (!writing) return;
    const timer = setInterval(() => void refresh(), 4000);
    return () => clearInterval(timer);
  }, [writing]);

  const toggleSelected = (id: string) =>
    setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  const toggleReady = async (m: Material) => {
    setMaterials((list) => list.map((x) => (x.id === m.id ? { ...x, ready: !x.ready, readyBy: 'user' } : x)));
    await api.setReady(m.slug, m.name, !m.ready).catch(() => void refresh());
  };

  // One design for the whole selection, one file at a time — each push is a long request
  // (restyle + Gamma poll), and running them in parallel just risks Gamma rate limits.
  const sendSelected = async (design: string | null) => {
    setModal('none');
    setError(null);
    for (const m of materials.filter((x) => selected.includes(x.id))) {
      setBusy(m.id);
      try {
        const { gammaUrl } = await api.sendToGamma(m.slug, m.name, design);
        setMaterials((list) => list.map((x) => (x.id === m.id ? { ...x, gammaUrl } : x)));
        setSelected((ids) => ids.filter((id) => id !== m.id));
      } catch (e: any) {
        setError(`${m.name}: ${e?.message ?? 'Gamma push failed'}`);
      }
    }
    setBusy(null);
  };

  // A new course is just a plan.json with no lessons — the same thing the agent proposes,
  // minus the content. Lessons get added to it by hand, or written into it from a chat.
  const createCourse = async () => {
    const title = (newCourse ?? '').trim();
    setNewCourse(null);
    if (!title) return;
    setError(null);
    try {
      await coursesApi.createCourse(title);
      await refresh();
    } catch (e: any) {
      setError(e?.message ?? 'could not create course');
    }
  };

  // The course outlived its chat. Start a new one already attached to the course, and hand
  // the agent the state the lost transcript held. Both writes happen BEFORE navigating, so
  // the message is on disk by the time the chat view hydrates it.
  const startChat = async (group: CourseGroup) => {
    setError(null);
    try {
      const session = await sessionsApi.createSession({ courseSlug: group.slug });
      await sessionsApi.sendMessage(session.id, courseSeedMessage(group));
      onOpenChat(session.id);
    } catch (e: any) {
      setError(e?.message ?? 'could not start a chat for this course');
    }
  };

  const saveDesign = async (name: string, body: string) => {
    const d = await templatesApi.saveTemplate('design', name, body);
    await refreshDesigns();
    return d;
  };

  const ready = materials.filter((m) => m.ready).length;
  const sendable = selected.filter((id) => materials.find((m) => m.id === id)?.ready).length;

  return (
    <div className="materials">
      <header className="materials__head">
        <h2>Course material</h2>
        <span className="muted">
          {ready} of {materials.length} ready for Gamma
        </span>
        <button className="btn btn--ghost" onClick={() => setNewCourse('')}>
          New course
        </button>
        <button className="btn btn--ghost" onClick={() => setModal('designs')}>
          Design templates
        </button>
        <button className="btn" disabled={!sendable || busy !== null} onClick={() => setModal('pick')}>
          {busy ? 'Sending…' : `Send ${sendable || ''} to Gamma`}
        </button>
        <button className="btn btn--ghost" onClick={onClose}>
          Back to chat
        </button>
      </header>

      {error && <p className="materials__error">{error}</p>}

      {newCourse !== null && (
        <div className="materials__new">
          <input
            autoFocus
            placeholder="Course title"
            value={newCourse}
            onChange={(e) => setNewCourse(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void createCourse();
              if (e.key === 'Escape') setNewCourse(null);
            }}
          />
          <button className="btn btn--small" onClick={() => void createCourse()}>
            Create
          </button>
          <button className="btn btn--ghost btn--small" onClick={() => setNewCourse(null)}>
            Cancel
          </button>
        </div>
      )}

      <div className="materials__body">
        {!materials.length && !plans.length && <p className="muted">Nothing in vault/courses/ yet.</p>}
        {groupByCourse(materials, plans).map((group) => (
          <MaterialsCourse
            key={group.slug}
            slug={group.slug}
            title={group.title}
            hasPlan={!!group.plan}
            chatId={sessions.find((s) => s.courseSlug === group.slug)?.id ?? null}
            onStartChat={() => void startChat(group)}
            rows={group.rows}
            selected={selected}
            busy={busy}
            onToggleSelected={toggleSelected}
            onToggleReady={(m) => void toggleReady(m)}
            onView={setViewing}
            onChanged={() => void refresh()}
            onError={setError}
          />
        ))}
      </div>

      {modal === 'pick' && (
        <DesignPicker
          designs={designs}
          count={sendable}
          onPick={(slug) => void sendSelected(slug)}
          onCancel={() => setModal('none')}
          onManage={() => setModal('designs')}
        />
      )}
      {modal === 'designs' && (
        <DesignManager designs={designs} onSave={saveDesign} onClose={() => setModal('none')} />
      )}

      {/* An edit changes the slide count and the auto-ready flag, so re-list on close. */}
      {viewing && (
        <MaterialViewer
          slug={viewing.slug}
          name={viewing.name}
          onClose={() => {
            setViewing(null);
            void refresh();
          }}
        />
      )}
    </div>
  );
}
