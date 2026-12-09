import React from 'react';

export function Slider({ min, max, value, ...props }) {
  const fill = 100 * (Number(value) - Number(min)) / (Number(max) - Number(min));
  return <input {...props} className="slider" type="range" min={min} max={max} value={value} style={{ '--slider-fill': `${Math.max(0, Math.min(100, fill))}%` }} />;
}
