import React from 'react';

// Tableforge mark: a d20 over an anvil. Glyph only, no plate. It is filled with
// currentColor, so it takes the text colour of whatever it sits in and works on
// light and dark backgrounds. Source: design/logo/logo-mark.svg.
export function LogoMark({ size = 24, className = '', title }) {
  return (
    <svg
      className={`logo-mark ${className}`.trim()}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="-258 -310 530 620"
      width={Math.round((size * 530) / 620)}
      height={size}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <g transform="translate(-7.00,0) scale(1.0) translate(0,-82.0)"><path d="M-238.00,172.00 L100.00,172.00 Q215.00,174.00 262.00,238.00 Q190.00,272.00 122.00,280.00 Q100.00,286.00 92.00,306.00 L92.00,300.00 Q92.00,336.00 136.00,348.00 L165.00,386.00 L-165.00,386.00 L-136.00,348.00 Q-92.00,336.00 -92.00,300.00 L-92.00,290.00 Q-96.00,248.00 -150.00,242.00 L-238.00,242.00 Z" fill="currentColor" stroke="currentColor" stroke-width="6" stroke-linejoin="round"/><path d="M0.00,-222.00 L192.26,-111.00 L192.26,111.00 L0.00,222.00 L-192.26,111.00 L-192.26,-111.00Z M-99.97,-57.72 L99.97,-57.72 L0.00,115.44Z" fill="currentColor" fill-rule="evenodd"/></g>
    </svg>
  );
}
