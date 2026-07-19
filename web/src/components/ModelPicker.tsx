import type { ModelInfo } from '../lib/types';

interface Props {
  models: ModelInfo[];
  current: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

export function ModelPicker({ models, current, onChange, disabled }: Props) {
  if (models.length === 0) return null;
  return (
    <div className="modelpicker">
      <label className="modelpicker__label" htmlFor="model-select">
        Model
      </label>
      <select
        id="model-select"
        className="modelpicker__select"
        value={current}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {models.map((m) => (
          <option key={m.value} value={m.value} title={m.description}>
            {m.displayName}
          </option>
        ))}
      </select>
    </div>
  );
}
