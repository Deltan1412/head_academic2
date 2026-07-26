interface Props {
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onClose: () => void;
}

// A centered modal with a large textarea, over the whole app. Here Enter is a newline
// and Cmd/Ctrl+Enter sends — the opposite of the inline box.
export function ExpandedEditor({ value, disabled, onChange, onSubmit, onClose }: Props) {
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal__box" onClick={(e) => e.stopPropagation()}>
        {/* Modal header: "Message" title + Collapse */}
        <header className="modal__head">
          <h3>Message</h3>
          <button className="btn btn--ghost btn--small" onClick={onClose}>
            Collapse
          </button>
        </header>
        {/* Big writing area — here Enter is a newline, Cmd/Ctrl+Enter sends */}
        <textarea
          className="modal__area"
          placeholder="Write your message…"
          value={value}
          autoFocus
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              onSubmit();
            }
          }}
        />
        {/* Modal footer: key-hint + Send */}
        <div className="modal__actions">
          <span className="muted">Enter for a new line · Cmd/Ctrl+Enter to send</span>
          <button className="btn" onClick={onSubmit} disabled={disabled || !value.trim()}>
            Send
          </button>
        </div>
      </div>
    </div>
  );
}
