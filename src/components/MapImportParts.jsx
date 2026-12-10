import React from 'react';
import { FileUp } from 'lucide-react';

export const countLabel = (count, singular, plural = `${singular}s`) => `${count} ${count === 1 ? singular : plural}`;

// File picker and drop target shared by the map import dialogs.
export function MapDropzone({ id, label, hint, accept, fileName, invalid, errorId, busy, fileRef, fileDrop, onFile }) {
  return (
    <div className="map-import-drop dropzone" {...fileDrop}>
      <FileUp size={24} aria-hidden="true" />
      {fileName && <b className="map-import-file">{fileName}</b>}
      <label htmlFor={id}>{label}</label>
      <input ref={fileRef} id={id} type="file" aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined} accept={accept} disabled={busy}
        onChange={(event) => { onFile(event.target.files?.[0]); event.target.value = ''; }} />
      <small>{hint}</small>
    </div>
  );
}

export function ImportNotes({ warnings }) {
  if (!warnings.length) return null;
  return (
    <div className="map-import-notes">
      <strong>Import notes</strong>
      <ul>{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
    </div>
  );
}
