import { useState } from 'react';
import type { TemplateSummary, TemplateType } from '../../lib/types';
import { KIND, nameFromGammaUrl } from './helpers';

type Menu =
  | { mode: 'closed' }
  | { mode: 'list' }
  | { mode: 'new'; type: TemplateType }
  | { mode: 'gamma' }; // paste a Gamma deck URL to reuse its design

interface Props {
  templates: Record<TemplateType, TemplateSummary[]>;
  active: Record<TemplateType, string | null>;
  onSelectTemplate: (type: TemplateType, slug: string | null) => void;
  onSaveTemplate: (type: TemplateType, name: string, body: string) => Promise<unknown>;
  onOpenMenu?: () => void; // chance to refresh the lists before they show
}

// The "+" button and the templates modal it opens — owns its own open/close, name and
// body state so the parent composer doesn't have to.
export function TemplateMenu({ templates, active, onSelectTemplate, onSaveTemplate, onOpenMenu }: Props) {
  const [menu, setMenu] = useState<Menu>({ mode: 'closed' });
  const [name, setName] = useState('');
  const [body, setBody] = useState('');

  const close = () => setMenu({ mode: 'closed' });

  const openMenu = () => {
    onOpenMenu?.();
    setMenu({ mode: 'list' });
  };

  const saveNew = async (type: TemplateType) => {
    if (!name.trim()) return;
    const t = (await onSaveTemplate(type, name.trim(), body)) as TemplateSummary;
    if (t?.slug) onSelectTemplate(type, t.slug); // apply it right away
    setName('');
    setBody('');
    close();
  };

  // Save a pasted deck URL as a design template with a `gamma:` frontmatter — pushToGamma
  // then remixes that deck (from-template) instead of generating a fresh look. `body` holds
  // the URL here; save() on the server lifts the gamma line out of the frontmatter.
  const saveGammaDeck = async () => {
    const url = body.trim();
    if (!name.trim() || !url) return;
    const md = `---\ngamma: ${url}\n---\n\nReuses the Gamma deck at ${url} — its design, layout and structure, with fresh content.`;
    const t = (await onSaveTemplate('design', name.trim(), md)) as TemplateSummary;
    if (t?.slug) onSelectTemplate('design', t.slug);
    setName('');
    setBody('');
    close();
  };

  // One scrollable column inside the modal — the "Content · What gets built" (or "Design ·
  // How the deck looks") heading, a "None" row, one row per saved template with the
  // current pick highlighted, and a "+ New … template…" row that opens the form on top.
  const column = (type: TemplateType) => {
    const k = KIND[type];
    return (
      <div className="composer__col" key={type}>
        {/* Grey section heading, e.g. "Content · What gets built" */}
        <div className="composer__menu-head">
          {k.label} <span className="muted">· {k.hint}</span>
        </div>
        {/* "None" row — clears the pick for this type */}
        <button
          className={`composer__menu-item${!active[type] ? ' is-active' : ''}`}
          onClick={() => {
            onSelectTemplate(type, null);
            close();
          }}
        >
          {k.none}
        </button>
        {/* One selectable row per saved template */}
        {templates[type].map((t) => (
          <button
            key={t.slug}
            className={`composer__menu-item${t.slug === active[type] ? ' is-active' : ''}`}
            onClick={() => {
              onSelectTemplate(type, t.slug);
              close();
            }}
          >
            {t.name}
          </button>
        ))}
        {/* Opens the new-template form for this type */}
        <button className="composer__menu-item muted" onClick={() => setMenu({ mode: 'new', type })}>
          + New {k.label.toLowerCase()} template…
        </button>
        {/* Design only: reuse a deck the teacher built by hand in Gamma (paste its URL) */}
        {type === 'design' && (
          <button className="btn btn--ghost btn--small composer__col-cta" onClick={() => setMenu({ mode: 'gamma' })}>
            Import gamma design
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="composer__plus-wrap">
      {/* The round "+" button — opens the templates modal */}
      <button
        className="composer__plus"
        onClick={() => (menu.mode === 'closed' ? openMenu() : close())}
        title="Content and design templates"
        aria-label="Templates"
      >
        +
      </button>

      {/* The templates modal: two scrollable columns, Content | Design. Stays mounted
          underneath while a form sits on top of it. */}
      {menu.mode !== 'closed' && (
        <div className="modal" onClick={close}>
          <div className="modal__box modal__box--cols" onClick={(e) => e.stopPropagation()}>
            <header className="modal__head">
              <h3>Templates</h3>
              <button className="btn btn--ghost btn--small" onClick={close}>
                Close
              </button>
            </header>
            <div className="composer__cols">
              {column('content')}
              {column('design')}
            </div>
          </div>
        </div>
      )}

      {/* Layered on top of the whole block: the "New … template" editor (name + body) */}
      {menu.mode === 'new' && (
        <div className="modal modal--stacked" onClick={() => setMenu({ mode: 'list' })}>
          <div className="modal__box modal__box--narrow" onClick={(e) => e.stopPropagation()}>
            <header className="modal__head">
              <h3>New {KIND[menu.type].label.toLowerCase()} template</h3>
            </header>
            {/* Template name field */}
            <input
              className="composer__field"
              placeholder="Name, e.g. Survival 4-day"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
            {/* Template body field — placeholder differs per type (content vs design) */}
            <textarea
              className="composer__field composer__field--area"
              placeholder={KIND[menu.type].placeholder}
              value={body}
              rows={8}
              onChange={(e) => setBody(e.target.value)}
            />
            {/* Footer: Back (to the columns) and Save */}
            <div className="modal__actions">
              <button className="btn btn--ghost" onClick={() => setMenu({ mode: 'list' })}>
                Back
              </button>
              <button className="btn" onClick={() => void saveNew(menu.type)} disabled={!name.trim()}>
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Layered on top of the whole block: paste a deck URL to reuse its design */}
      {menu.mode === 'gamma' && (
        <div className="modal modal--stacked" onClick={() => setMenu({ mode: 'list' })}>
          <div className="modal__box modal__box--narrow" onClick={(e) => e.stopPropagation()}>
            <header className="modal__head">
              <h3>Import gamma design</h3>
            </header>
            {/* The deck URL (or bare id) — pasting it also pre-fills the name */}
            <input
              className="composer__field"
              placeholder="https://gamma.app/docs/…"
              value={body}
              autoFocus
              onChange={(e) => {
                setBody(e.target.value);
                if (!name.trim()) setName(nameFromGammaUrl(e.target.value));
              }}
            />
            {/* The name it shows up as in the Design list */}
            <input
              className="composer__field"
              placeholder="Name for this look, e.g. My Survival Deck"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <div className="modal__actions">
              <button className="btn btn--ghost" onClick={() => setMenu({ mode: 'list' })}>
                Back
              </button>
              <button className="btn" onClick={() => void saveGammaDeck()} disabled={!name.trim() || !body.trim()}>
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
