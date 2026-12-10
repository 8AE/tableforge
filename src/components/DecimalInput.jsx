import React, { useState } from 'react';

const format = (value) => (Number.isFinite(Number(value)) ? Number(value).toFixed(2) : '');

// A number field that keeps what you type while you type, then shows two
// decimals ("1.00") on blur, Enter, or a stepper change.
export function DecimalInput({ value, onValueChange, ...props }) {
  const [draft, setDraft] = useState(null);
  const commit = () => {
    if (draft === null) return;
    if (draft.trim() !== '' && Number.isFinite(Number(draft))) onValueChange(Number(draft));
    setDraft(null);
  };
  return (
    <input
      {...props}
      type="number"
      value={draft ?? format(value)}
      onChange={(event) => {
        const raw = event.target.value;
        // Stepper arrows and arrow keys arrive without an inputType; typing has one.
        const stepped = !event.nativeEvent?.inputType;
        if (raw.trim() !== '' && Number.isFinite(Number(raw))) onValueChange(Number(raw));
        setDraft(stepped ? null : raw);
      }}
      onBlur={commit}
      onKeyDown={(event) => { if (event.key === 'Enter') commit(); props.onKeyDown?.(event); }}
    />
  );
}
