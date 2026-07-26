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

// The "+" button and the templates popover that hangs off it — owns its own open/close,
// name and body state so the parent composer doesn't have to.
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

  // One block inside the "+" popover — the "Content · What gets built" (or "Design ·
  // How the deck looks") heading, a "None" row, one row per saved template with the
  // current pick highlighted, and a "+ New … template…" row that swaps to the form.
  const section = (type: TemplateType) => {
    const k = KIND[type];
    return (
      <div key={type}>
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
          <button className="composer__menu-item muted" onClick={() => setMenu({ mode: 'gamma' })}>
            🔗 Reuse a Gamma deck (paste URL)…
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="composer__plus-wrap">
      {/* The round "+" button — toggles the templates popover */}
      <button
        className="composer__plus"
        onClick={() => (menu.mode === 'closed' ? openMenu() : close())}
        title="Content and design templates"
        aria-label="Templates"
      >
        +
      </button>

      {/* Invisible full-screen catch — click anywhere off the popover to close it */}
      {menu.mode !== 'closed' && <div className="composer__backdrop" onClick={close} />}

      {/* Popover, list mode: Content section, divider, Design section */}
      {menu.mode === 'list' && (
        <div className="composer__menu">
          {section('content')}
          <div className="composer__menu-sep" />
          {section('design')}
        </div>
      )}

      {/* Popover, form mode: the "New … template" editor (name + body + Back/Save) */}
      {menu.mode === 'new' && (
        <div className="composer__menu composer__menu--form">
          {/* Form heading, e.g. "New design template" */}
          <div className="composer__menu-head">New {KIND[menu.type].label.toLowerCase()} template</div>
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
            rows={6}
            onChange={(e) => setBody(e.target.value)}
          />
          {/* Footer: Back (to the list) and Save */}
          <div className="composer__menu-actions">
            <button className="btn btn--ghost" onClick={() => setMenu({ mode: 'list' })}>
              Back
            </button>
            <button className="btn" onClick={() => void saveNew(menu.type)} disabled={!name.trim()}>
              Save
            </button>
          </div>
        </div>
      )}

      {/* Popover, Gamma mode: paste a deck URL to reuse its design as a design template */}
      {menu.mode === 'gamma' && (
        <div className="composer__menu composer__menu--form">
          <div className="composer__menu-head">Reuse a Gamma deck</div>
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
          <div className="composer__menu-actions">
            <button className="btn btn--ghost" onClick={() => setMenu({ mode: 'list' })}>
              Back
            </button>
            <button className="btn" onClick={() => void saveGammaDeck()} disabled={!name.trim() || !body.trim()}>
              Save
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
