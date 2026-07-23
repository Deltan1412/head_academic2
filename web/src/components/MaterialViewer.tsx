// Modal preview of one course material: rendered markdown by default, raw textarea once
// she hits Edit. Same .modal shell the Composer uses.
import { useEffect, useState } from 'react';
import { Markdown } from './Markdown';
import { courseFileUrl, readCourseFile, saveCourseFile } from '../api/courses';

export function MaterialViewer({ slug, name, onClose }: { slug: string; name: string; onClose: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null); // non-null while editing
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    readCourseFile(slug, name)
      .then(setText)
      .catch((e) => setError(e?.message ?? 'could not read the file'));
  }, [slug, name]);

  const dirty = draft !== null && draft !== text;
  const close = () => {
    if (dirty && !confirm('Discard your unsaved edits?')) return;
    onClose();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const save = async () => {
    if (draft === null) return;
    setSaving(true);
    setError(null);
    try {
      await saveCourseFile(slug, name, draft);
      setText(draft);
      setDraft(null);
    } catch (e: any) {
      setError(e?.message ?? 'save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal" onClick={close}>
      <div className="modal__box" role="dialog" aria-modal="true" aria-label={name} onClick={(e) => e.stopPropagation()}>
        <header className="modal__head">
          <h3>{name}</h3>
          <button className="btn btn--ghost btn--small" onClick={close}>
            Close
          </button>
        </header>

        {error && <p className="materials__error">{error}</p>}

        {text === null && !error ? (
          <p className="muted">Loading…</p>
        ) : draft === null ? (
          <div className="modal__md">
            <Markdown text={text ?? ''} />
          </div>
        ) : (
          <textarea className="modal__area" value={draft} autoFocus onChange={(e) => setDraft(e.target.value)} />
        )}

        <div className="modal__actions">
          <a className="link" href={courseFileUrl(slug, name)} target="_blank" rel="noreferrer">
            Open raw ↗
          </a>
          {draft === null ? (
            <button className="btn" disabled={text === null} onClick={() => setDraft(text ?? '')}>
              Edit
            </button>
          ) : (
            <>
              <button className="btn btn--ghost" onClick={() => setDraft(null)} disabled={saving}>
                Cancel
              </button>
              <button className="btn" onClick={() => void save()} disabled={saving || !dirty}>
                {saving ? 'Saving…' : 'Save'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
