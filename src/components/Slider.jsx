import React from 'react';

export function Slider({ min, max, value, ...props }) {
  const span = Number(max) - Number(min);
  const fraction = span > 0 ? (Number(value) - Number(min)) / span : 0;
  const fill = Math.max(0, Math.min(1, fraction));
  return <input {...props} className="slider" type="range" min={min} max={max} value={value} style={{ '--slider-fill': fill }} />;
}
