// The materials page (#/materials): every markdown file in vault/courses/, grouped by
// course, each with its Gamma-readiness state. Ready means "slide-by-slide, send it as-is" —
// the server marks that automatically from the slide headings, and she can override it here.
import { useEffect, useState } from 'react';
import type { Material } from '../lib/types';
import { courseFileUrl } from '../api/courses';
import * as api from '../api/materials';

function groupByCourse(materials: Material[]): [string, Material[]][] {
  const groups = new Map<string, Material[]>();
  for (const m of materials) groups.set(m.course, [...(groups.get(m.course) ?? []), m]);
  return [...groups];
}

export function MaterialsPanel({ onClose }: { onClose: () => void }) {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [busy, setBusy] = useState<string | null>(null); // material id mid-request
  const [error, setError] = useState<string | null>(null);

  const refresh = () => api.listMaterials().then(setMaterials).catch(() => setMaterials([]));
  useEffect(() => {
    void refresh();
  }, []);

  const toggleReady = async (m: Material) => {
    setMaterials((list) => list.map((x) => (x.id === m.id ? { ...x, ready: !x.ready, readyBy: 'user' } : x)));
    await api.setReady(m.slug, m.name, !m.ready).catch(() => void refresh());
  };

  const send = async (m: Material) => {
    setBusy(m.id);
    setError(null);
    try {
      const { gammaUrl } = await api.sendToGamma(m.slug, m.name);
      setMaterials((list) => list.map((x) => (x.id === m.id ? { ...x, gammaUrl } : x)));
    } catch (e: any) {
      setError(`${m.name}: ${e?.message ?? 'Gamma push failed'}`);
    } finally {
      setBusy(null);
    }
  };

  const ready = materials.filter((m) => m.ready).length;

  return (
    <div className="materials">
      <header className="materials__head">
        <h2>Course material</h2>
        <span className="muted">
          {ready} of {materials.length} ready for Gamma
        </span>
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
                  <a className="material__name" href={courseFileUrl(m.slug, m.name)} target="_blank" rel="noreferrer">
                    {m.name} ↗
                  </a>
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
                  {m.gammaUrl ? (
                    <a className="link link--gamma" href={m.gammaUrl} target="_blank" rel="noreferrer">
                      Gamma ↗
                    </a>
                  ) : (
                    <button
                      className="btn btn--small"
                      disabled={!m.ready || busy !== null}
                      onClick={() => void send(m)}
                    >
                      {busy === m.id ? 'Sending…' : 'Send to Gamma'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
