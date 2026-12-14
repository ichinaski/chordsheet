// The song's key, for Roman numerals and spelling: None, the key the chords suggest, and the 24 keys. Never printed.

import React from 'react';
import { ALL_KEYS, keyName, type MusicalKey } from '../model/music';

interface KeyMenuProps {
  value: MusicalKey | null;
  suggested: MusicalKey | null;
  onChange: (key: MusicalKey | null) => void;
  className?: string;
  id?: string;
}

const id = (key: MusicalKey) => `${key.tonic}:${key.mode}`;

export function KeyMenu({ value, suggested, onChange, className, id: elementId }: KeyMenuProps): React.ReactElement {
  return (
    <select
      id={elementId}
      className={`select-input ${className ?? ''}`}
      aria-label={elementId ? undefined : 'Key'}
      data-qa="key"
      value={value ? id(value) : 'none'}
      onChange={(e) => {
        const raw = e.target.value === 'suggested' ? suggested : (ALL_KEYS.find((k) => id(k) === e.target.value) ?? null);
        onChange(raw ? { ...raw } : null);
      }}
    >
      <option value="none">None</option>
      {suggested && !value && <option value="suggested">Suggested: {keyName(suggested)}</option>}
      <optgroup label="Keys">
        {ALL_KEYS.map((key) => (
          <option key={id(key)} value={id(key)}>
            {keyName(key)}
          </option>
        ))}
      </optgroup>
    </select>
  );
}
