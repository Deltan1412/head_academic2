import { useCallback, useEffect, useRef, useState } from 'react';
import { ACCEPT, uploadFile, type Upload } from '../../api/uploads';
import type { TemplateType } from '../../lib/types';
import { appendQuote, autosize, KIND, withAttachments, type Props } from './helpers';
import { TemplateMenu } from './TemplateMenu';
import { ExpandedEditor } from './ExpandedEditor';

export function Composer({
  onSend,
  onCancel,
  disabled,
  templates,
  active,
  onSelectTemplate,
  onSaveTemplate,
  onOpenMenu,
  quote,
}: Props) {
  const [value, setValue] = useState('');
  const [expanded, setExpanded] = useState(false);
  // Files she has attached to THIS draft. Uploaded (and converted) on pick, so by send time
  // each one is already a path the agent can open.
  const [files, setFiles] = useState<Upload[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Re-fit the inline box whenever the text changes (typing, send-clear, collapse).
  useEffect(() => {
    if (taRef.current) autosize(taRef.current);
  }, [value, expanded]);

  // "Add to chat" from the transcript: append the passage as a blockquote, caret after it.
  // Keyed on the counter, not the text, so quoting the same line twice still lands twice.
  useEffect(() => {
    if (!quote) return;
    const next = appendQuote(value, quote.text);
    setValue(next);
    taRef.current?.focus();
    // The textarea still holds the old value this tick; move the caret once React has committed.
    requestAnimationFrame(() => taRef.current?.setSelectionRange(next.length, next.length));
  }, [quote?.n]);

  // Fallback copy of the last prompt: the server normally hands it back on cancel, but if
  // something else landed in the transcript first it can't, and losing her typing is not ok.
  const lastSent = useRef('');

  // A .pptx has to reach the server before it can be sent — it may need converting — so the
  // pick uploads immediately and the chip only appears once there is something readable.
  const attach = useCallback(async (picked: FileList | null) => {
    const chosen = Array.from(picked ?? []);
    if (!chosen.length) return;
    setUploading(true);
    setUploadError(null);
    try {
      const done = await Promise.all(chosen.map(uploadFile));
      setFiles((prev) => [...prev, ...done]);
    } catch (err: any) {
      setUploadError(err?.message ?? 'could not attach that file');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = ''; // so re-picking the same file fires again
    }
  }, []);

  const submit = useCallback(() => {
    const text = value.trim();
    // An attachment on its own is a real message ("here, look at this").
    if ((!text && !files.length) || disabled) return;
    lastSent.current = text;
    onSend(withAttachments(text, files));
    setValue('');
    setFiles([]);
    setUploadError(null);
    setExpanded(false);
  }, [value, files, disabled, onSend]);

  const cancel = useCallback(async () => {
    const restored = await onCancel();
    setValue(restored ?? lastSent.current);
  }, [onCancel]);

  // One pill in the chip row above the input, e.g. "Design: Cream & Rose" with an "×".
  const chip = (type: TemplateType) => {
    const t = templates[type].find((x) => x.slug === active[type]);
    if (!t) return null;
    return (
      <div className="composer__chip" title={`Active ${type} template for this chat`}>
        <span>
          {KIND[type].label}: {t.name}
        </span>
        {/* The "×" that clears this pill */}
        <button
          className="composer__chip-x"
          onClick={() => onSelectTemplate(type, null)}
          aria-label={`Clear ${type} template`}
        >
          ×
        </button>
      </div>
    );
  };

  return (
    // The whole composer bar pinned at the bottom of the chat.
    <div className="composer">
      {/* Chip row ABOVE the input — active template pills, then anything she has attached. */}
      {(active.content || active.design || files.length > 0 || uploading || uploadError) && (
        <div className="composer__chips">
          {chip('content')}
          {chip('design')}
          {files.map((f) => (
            <div className="composer__chip" key={f.path} title={f.note}>
              <span>📎 {f.name}</span>
              <button
                className="composer__chip-x"
                onClick={() => setFiles((prev) => prev.filter((x) => x.path !== f.path))}
                aria-label={`Remove ${f.name}`}
              >
                ×
              </button>
            </div>
          ))}
          {uploading && <span className="muted">attaching…</span>}
          {uploadError && <span className="composer__chip-error">{uploadError}</span>}
        </div>
      )}

      {/* The input row itself: [+]  [ text box ]  [⤢]  [Send] */}
      <div className="composer__row">
        {/* Left "+" button and the templates popover that hangs off it */}
        <TemplateMenu
          templates={templates}
          active={active}
          onSelectTemplate={onSelectTemplate}
          onSaveTemplate={onSaveTemplate}
          onOpenMenu={onOpenMenu}
        />

        {/* Attach: PDFs and images the agent reads as-is, .pptx/.docx get converted on the way in */}
        <button
          className="composer__expand"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          title="Attach a PDF, slide deck, document or image"
          aria-label="Attach a file"
        >
          📎
        </button>
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          onChange={(e) => void attach(e.target.files)}
        />

        {/* The main message box — one line that auto-grows to 5; Enter sends, Shift+Enter newline */}
        <textarea
          ref={taRef}
          className="composer__input"
          placeholder="Brainstorm a course, or ask for a change…"
          value={value}
          rows={1}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        {/* The "⤢" icon to the right of the box — opens the big editor modal */}
        <button
          className="composer__expand"
          onClick={() => setExpanded(true)}
          title="Expand editor"
          aria-label="Expand editor"
        >
          ⤢
        </button>
        {/* The far-right button: Send normally, Cancel while a turn is running */}
        {disabled ? (
          <button className="btn btn--cancel" onClick={() => void cancel()} title="Stop and edit the prompt">
            Cancel
          </button>
        ) : (
          <button className="btn" onClick={submit} disabled={(!value.trim() && !files.length) || uploading}>
            Send
          </button>
        )}
      </div>

      {/* Expanded editor: a centered modal with a large textarea, over the whole app */}
      {expanded && (
        <ExpandedEditor
          value={value}
          disabled={disabled}
          onChange={setValue}
          onSubmit={submit}
          onClose={() => setExpanded(false)}
        />
      )}
    </div>
  );
}
