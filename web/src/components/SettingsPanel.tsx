// The settings page (#/settings). Everything that configures the app rather than a
// course: the Gamma API key and the model. Same overlay shape as MaterialsPanel.
import { useEffect, useState } from 'react';
import type { GammaSettings } from '../lib/types';
import { ModelPicker } from './ModelPicker';
import { useModels } from '../hooks/useModels';
import * as api from '../api/settings';

interface Props {
  onClose: () => void;
}

export function SettingsPanel({ onClose }: Props) {
  const models = useModels();
  const [gamma, setGamma] = useState<GammaSettings | null>(null);
  const [key, setKey] = useState(''); // what she's typing; never pre-filled with the real key
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api.getGammaSetting().then(setGamma).catch(() => setGamma(null));
  }, []);

  // Save the typed key, or clear the stored one when `next` is null.
  const save = async (next: string | null) => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      setGamma(await api.setGammaSetting(next));
      setKey('');
      setSaved(true);
    } catch (e: any) {
      setError(e?.message ?? 'could not save the key');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="materials">
      <header className="materials__head">
        <h2>Settings</h2>
        <button className="btn btn--ghost" onClick={onClose}>
          Back to chat
        </button>
      </header>

      {error && <p className="materials__error">{error}</p>}

      <div className="settings__body">
        <section className="settings__group">
          <h3>Gamma API key</h3>
          <p className="muted">
            {gamma === null
              ? 'Checking…'
              : gamma.configured
                ? `Configured — ends in ${gamma.hint}. Decks are pushed to Gamma.`
                : 'Not set — decks fall back to downloadable markdown.'}
          </p>
          <div className="settings__row">
            <input
              type="password"
              className="settings__input"
              placeholder={gamma?.configured ? 'Enter a new key to replace it' : 'sk-gamma-…'}
              value={key}
              autoComplete="off"
              disabled={busy}
              onChange={(e) => setKey(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && key.trim() && void save(key.trim())}
            />
            <button className="btn" disabled={busy || !key.trim()} onClick={() => void save(key.trim())}>
              {busy ? 'Checking…' : 'Save'}
            </button>
            {gamma?.configured && (
              <button className="btn btn--ghost" disabled={busy} onClick={() => void save(null)}>
                Clear
              </button>
            )}
          </div>
          {saved && !error && <p className="settings__ok">Saved.</p>}
          <p className="muted settings__note">
            Verified with Gamma before saving, then written to the server's .env — it survives a restart
            and is never sent back to this page.
          </p>
        </section>

        <section className="settings__group">
          <h3>Model</h3>
          <ModelPicker
            models={models.models}
            current={models.current}
            onChange={(v) => void models.change(v)}
            disabled={models.saving}
          />
        </section>
      </div>
    </div>
  );
}
