import React, { useEffect, useState } from 'react';
import tokens from '../theme/tokens.json';
import { LogoMark } from './LogoMark.jsx';

export function SplashCard({ splash, images = [], theme }) {
  // The TV follows its device even when a GM in the same browser has
  // selected a theme. The editor can preview either palette.
  const [system, setSystem] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  useEffect(() => {
    if (theme) return;
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const sync = () => setSystem(query.matches ? 'dark' : 'light');
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, [theme]);
  const palette = tokens[theme || system];
  const { title, subtitle, assetId } = splash;
  const image = assetId && images.find((asset) => asset.id === assetId);
  return <div className="tv-splash" style={{
    '--tv-splash-bg': palette.bg, '--tv-splash-ink': palette.ink, '--tv-splash-ink2': palette.ink2,
  }}>
    {image && <img src={image.path} alt="" />}
    {title.trim() || subtitle.trim() ? <div className="splash-text">
      {title.trim() && <h1>{title}</h1>}
      {subtitle.trim() && <p>{subtitle}</p>}
    </div> : !image && <LogoMark title="Table Forge" />}
  </div>;
}
