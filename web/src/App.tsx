// Composition root: wires the two hooks to the presentational components. No logic here.
import { useEffect } from 'react';
import { useSessions } from './hooks/useSessions';
import { useChat } from './hooks/useChat';
import { useModels } from './hooks/useModels';
import { SessionList } from './components/SessionList';
import { MessageList } from './components/MessageList';
import { Composer } from './components/Composer';
import { CoursePanel } from './components/CoursePanel';
import { ModelPicker } from './components/ModelPicker';

export default function App() {
  const { sessions, currentId, setCurrentId, refresh, create, remove, rename } = useSessions();
  const chat = useChat(currentId);
  const models = useModels();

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
          <ModelPicker
            models={models.models}
            current={models.current}
            onChange={(v) => void models.change(v)}
            disabled={models.saving}
          />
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
              thoughtMs={chat.thoughtMs}
            />
            <Composer onSend={chat.send} disabled={chat.thinking} />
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

      <CoursePanel course={chat.course} progress={chat.progress} notices={chat.notices} onApprove={chat.approve} />
    </div>
  );
}
