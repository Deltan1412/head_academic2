// The materials page (#/materials): every markdown file in vault/courses/, grouped by
// course, each with its Gamma-readiness state. Ready means "slide-by-slide, send it as-is" —
// the server marks that automatically from the slide headings, and she can override it here.
import { useEffect, useState } from 'react';
import type { Material, TemplateSummary } from '../lib/types';
import { MaterialViewer } from './MaterialViewer';
import { DesignManager, DesignPicker } from './DesignPanel';
import * as api from '../api/materials';
import * as templatesApi from '../api/templates';

function groupByCourse(materials: Material[]): [string, Material[]][] {
  const groups = new Map<string, Material[]>();
  for (const m of materials) groups.set(m.course, [...(groups.get(m.course) ?? []), m]);
  return [...groups];
}

export function MaterialsPanel({ onClose }: { onClose: () => void }) {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [busy, setBusy] = useState<string | null>(null); // material id mid-request
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Material | null>(null);
  const [designs, setDesigns] = useState<TemplateSummary[]>([]);
  const [selected, setSelected] = useState<string[]>([]); // material ids queued for Gamma
  const [modal, setModal] = useState<'none' | 'pick' | 'designs'>('none');

  const refresh = () => api.listMaterials().then(setMaterials).catch(() => setMaterials([]));
  const refreshDesigns = () =>
    templatesApi.listTemplates('design').then(setDesigns).catch(() => setDesigns([]));
  useEffect(() => {
    void refresh();
    void refreshDesigns();
  }, []);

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

      <div className="materials__body">
        {!materials.length && <p className="muted">Nothing in vault/courses/ yet.</p>}
        {groupByCourse(materials).map(([course, files]) => (
          <section key={course} className="materials__course">
            <h3>{course}</h3>
            <ul className="materials__files">
              {files.map((m) => (
                <li key={m.id} className={`material${m.ready ? ' is-ready' : ''}`}>
                  <input
                    type="checkbox"
                    aria-label={`Select ${m.name}`}
                    disabled={!m.ready}
                    checked={selected.includes(m.id)}
                    onChange={() => toggleSelected(m.id)}
                  />
                  <button className="material__name" onClick={() => setViewing(m)}>
                    {m.name}
                  </button>
                  <span className="material__meta">
                    {m.slides ? `${m.slides} slides` : 'no slide format'} · {(m.chars / 1000).toFixed(1)}k chars ·{' '}
                    {new Date(m.updatedAt).toLocaleString()}
                  </span>
                  <span className={`badge badge--${m.ready ? 'done' : 'draft'}`}>
                    {m.ready ? (m.readyBy === 'user' ? 'ready (approved)' : 'ready (auto)') : 'not ready'}
                  </span>
                  <button className="btn btn--ghost btn--small" onClick={() => void toggleReady(m)}>
                    {m.ready ? 'Unmark' : 'Mark ready'}
                  </button>
                  {busy === m.id && <span className="muted">sending…</span>}
                  {m.gammaUrl && (
                    <a className="link link--gamma" href={m.gammaUrl} target="_blank" rel="noreferrer">
                      Gamma ↗
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </section>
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
