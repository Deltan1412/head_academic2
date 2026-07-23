// Slide-design templates: the "which look should this deck have?" prompt shown before a
// Gamma push, and the small manager that adds one from a .md file.
// A design template is just a markdown note describing the slide style.
import { useState } from 'react';
import type { TemplateSummary } from '../lib/types';

// Shown every time material goes to Gamma, so the look is always a deliberate choice.
export function DesignPicker({
  designs,
  count,
  onPick,
  onCancel,
  onManage,
}: {
  designs: TemplateSummary[];
  count: number;
  onPick: (slug: string | null) => void;
  onCancel: () => void;
  onManage: () => void;
}) {
  return (
    <div className="modal" onClick={onCancel}>
      <div className="modal__box modal__box--narrow" onClick={(e) => e.stopPropagation()}>
        <header className="modal__head">
          <h3>
            Which design template for {count} file{count === 1 ? '' : 's'}?
          </h3>
          <button className="btn btn--ghost btn--small" onClick={onCancel}>
            Cancel
          </button>
        </header>
        <div className="design__list">
          <button className="design__item" onClick={() => onPick(null)}>
            None — send the markdown as written
          </button>
          {designs.map((d) => (
            <button key={d.slug} className="design__item" onClick={() => onPick(d.slug)}>
              {d.name}
            </button>
          ))}
          {!designs.length && <p className="muted">No design templates yet.</p>}
        </div>
        <div className="modal__actions">
          <button className="btn btn--ghost btn--small" onClick={onManage}>
            + Add design template
          </button>
        </div>
      </div>
    </div>
  );
}

// Add a design template from a .md file (or pasted text).
// ponytail: .md only — a .pptx/.pdf drop would convert to this same .md on the server.
export function DesignManager({
  designs,
  onSave,
  onClose,
}: {
  designs: TemplateSummary[];
  onSave: (name: string, body: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loadFile = async (file: File) => {
    setBody(await file.text());
    // The file name is the obvious default title; she can still change it.
    if (!name.trim()) setName(file.name.replace(/\.md$/i, '').replace(/[-_]+/g, ' '));
  };

  const save = async () => {
    try {
      await onSave(name.trim(), body);
      onClose();
    } catch (e: any) {
      setError(e?.message ?? 'could not save');
    }
  };

  return (
    <div className="modal" onClick={onClose}>
      <div className="modal__box" onClick={(e) => e.stopPropagation()}>
        <header className="modal__head">
          <h3>Design templates</h3>
          <button className="btn btn--ghost btn--small" onClick={onClose}>
            Close
          </button>
        </header>

        {designs.length > 0 && (
          <p className="muted">Saved: {designs.map((d) => d.name).join(' · ')}</p>
        )}

        <input
          className="composer__field"
          placeholder="Name, e.g. Cream & Rose"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <label className="btn btn--ghost btn--small design__file">
          Choose .md file…
          <input
            type="file"
            accept=".md,text/markdown"
            hidden
            onChange={(e) => e.target.files?.[0] && void loadFile(e.target.files[0])}
          />
        </label>
        <textarea
          className="modal__area"
          placeholder="…or describe the slide design: colours, layout, one item per slide, word counts, answer strip…"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        {error && <p className="materials__error">{error}</p>}
        <div className="modal__actions">
          <span className="muted">
            Frontmatter: `theme: &lt;Gamma theme&gt;`, or `gamma: &lt;deck URL&gt;` to reuse your own deck's design.
          </span>
          <button className="btn" onClick={() => void save()} disabled={!name.trim() || !body.trim()}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
