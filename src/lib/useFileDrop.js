import { useState } from 'react';

export function useFileDrop(onFiles, disabled = false) {
  const [dragging, setDragging] = useState(false);
  return {
    'data-dragging': dragging && !disabled,
    onDragOver(event) {
      event.preventDefault();
      if (!disabled && event.dataTransfer.types.includes('Files')) setDragging(true);
    },
    onDragLeave(event) {
      if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
    },
    onDrop(event) {
      event.preventDefault();
      setDragging(false);
      if (!disabled) onFiles(event.dataTransfer.files);
    },
  };
}
