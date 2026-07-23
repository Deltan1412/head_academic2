// Composition root: wires the two hooks to the presentational components. No logic here.
import { useEffect, useState } from 'react';
import { useSessions } from './hooks/useSessions';
import { useChat } from './hooks/useChat';
import { useModels } from './hooks/useModels';
import { useTemplates } from './hooks/useTemplates';
import { SessionList } from './components/SessionList';
import { MessageList } from './components/MessageList';
import { Composer } from './components/Composer';
import { MaterialsPanel } from './components/MaterialsPanel';
import { ModelPicker } from './components/ModelPicker';

// Two pages, so the browser's own history/back button is the router. #/materials is the
// material panel; anything else is the chat.
function useHashRoute(): string {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash;
}

export default function App() {
  const route = useHashRoute();
  const { sessions, currentId, setCurrentId, refresh, create, remove, rename, setTemplate } = useSessions();
  const chat = useChat(currentId);
  const models = useModels();
  const content = useTemplates('content');
  const design = useTemplates('design');
  const current = sessions.find((s) => s.id === currentId);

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
            <a className="btn btn--ghost btn--small manage-btn" href="#/materials">
              Course material
            </a>
            <ModelPicker
              models={models.models}
              current={models.current}
              onChange={(v) => void models.change(v)}
              disabled={models.saving}
            />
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
            />
            <Composer
              onSend={chat.send}
              disabled={chat.thinking}
              templates={{ content: content.templates, design: design.templates }}
              active={current?.templates ?? { content: null, design: null }}
              onSelectTemplate={(type, slug) => currentId && void setTemplate(currentId, type, slug)}
              onSaveTemplate={(type, name, body) => (type === 'design' ? design : content).save(name, body)}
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

      {route === '#/materials' && <MaterialsPanel onClose={() => (window.location.hash = '')} />}
    </div>
  );
}
