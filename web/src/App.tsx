// Composition root: wires the two hooks to the presentational components. No logic here.
import { useEffect, useState } from 'react';
import { useSessions } from './hooks/useSessions';
import { useChat } from './hooks/useChat';
import { useTemplates } from './hooks/useTemplates';
import { SessionList } from './components/SessionList';
import { MessageList } from './components/MessageList';
import { Composer } from './components/Composer';
import { MaterialsPanel } from './components/MaterialsPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { ClaudeStatus } from './components/ClaudeStatus';

// The URL hash is the router: `#/c/<id>` selects a chat, and a trailing `/materials` or
// `/settings` opens that overlay on top of it.
function useHashRoute(): string {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash;
}

// Everything here needs the network (Claude, Gamma), so an offline window is useless.
// navigator.onLine only proves a link exists, not that the internet is reachable — good
// enough to catch "wifi is off", which is what it is for.
function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

export default function App() {
  const route = useHashRoute();
  const online = useOnline();
  const { sessions, currentId, setCurrentId, refresh, create, remove, rename, setTemplate } = useSessions();
  const chat = useChat(currentId);
  const content = useTemplates('content');
  const design = useTemplates('design');
  const current = sessions.find((s) => s.id === currentId);
  // Passages quoted out of the transcript, on their way to the composer. The counter is the
  // signal — the same text added twice must still register as two additions.
  const [quote, setQuote] = useState<{ text: string; n: number } | null>(null);
  const showMaterials = route.endsWith('/materials');
  const showSettings = route.endsWith('/settings');
  const chatHash = currentId ? `#/c/${encodeURIComponent(currentId)}` : '';
  const materialsHref = currentId ? `${chatHash}/materials` : '#/materials';
  const settingsHref = currentId ? `${chatHash}/settings` : '#/settings';

  // The server auto-titles a session from its first message, but only the reply carries
  // that back — pull it in once the first turn lands so the sidebar updates live.
  useEffect(() => {
    const session = sessions.find((s) => s.id === currentId);
    if (session?.title === 'New chat' && chat.messages.some((m) => m.role === 'assistant')) {
      void refresh();
    }
  }, [chat.messages, currentId, sessions, refresh]);

  return (
    <div className="app">
      <SessionList
        sessions={sessions}
        currentId={currentId}
        onSelect={setCurrentId}
        onNew={() => void create()}
        onDelete={(id) => void remove(id)}
        onRename={(id, title) => void rename(id, title)}
        footer={
          <>
            <a className="btn btn--ghost btn--small manage-btn" href={materialsHref}>
              Course material
            </a>
            <a className="btn btn--ghost btn--small manage-btn" href={settingsHref}>
              Settings
            </a>
            <ClaudeStatus online={online} />
          </>
        }
      />

      <main className="chat">
        {currentId ? (
          <>
            <MessageList
              messages={chat.messages}
              streaming={chat.streaming}
              thinking={chat.thinking}
              thinkingStartedAt={chat.thinkingStartedAt}
              activity={chat.activity}
              thoughtMs={chat.thoughtMs}
              course={chat.course}
              progress={chat.progress}
              notices={chat.notices}
              templates={content.templates}
              onApprove={chat.approve}
              onEdit={(id, text) => void chat.edit(id, text)}
              onSwitchVersion={(id) => void chat.switchVersion(id)}
              onQuote={(text) => setQuote((q) => ({ text, n: (q?.n ?? 0) + 1 }))}
            />
            <Composer
              onSend={chat.send}
              onCancel={chat.cancel}
              disabled={chat.thinking}
              templates={{ content: content.templates, design: design.templates }}
              active={current?.templates ?? { content: null, design: null }}
              onSelectTemplate={(type, slug) => currentId && void setTemplate(currentId, type, slug)}
              onSaveTemplate={(type, name, body) => (type === 'design' ? design : content).save(name, body)}
              quote={quote ?? undefined}
              onOpenMenu={() => {
                void content.refresh();
                void design.refresh();
              }}
            />
          </>
        ) : (
          <div className="chat__welcome">
            <h1>head_academic</h1>
            <p className="muted">Start a chat to brainstorm and generate a course.</p>
            <button className="btn" onClick={() => void create()}>
              New chat
            </button>
          </div>
        )}
      </main>

      {!online && (
        <div className="offline">
          <div className="offline__card">
            <h2>No internet connection</h2>
            <p>head_academic needs an internet connection to run. Reconnect to continue.</p>
          </div>
        </div>
      )}

      {showSettings && <SettingsPanel onClose={() => (window.location.hash = chatHash)} />}

      {showMaterials && (
        <MaterialsPanel
          onClose={() => (window.location.hash = chatHash)}
          sessions={sessions}
          onOpenChat={(id) => {
            void refresh(); // the chat was just created — get it into the sidebar
            setCurrentId(id); // writes the hash, which also closes this panel
          }}
        />
      )}
    </div>
  );
}
