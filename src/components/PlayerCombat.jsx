import React, { memo } from 'react';
import { Droplet, HeartCrack, Skull, Sparkles, Swords } from 'lucide-react';
import { TokenAvatar } from './TokenAvatar.jsx';
import { conditionIcons } from './conditionIcons.js';

export const TurnStrip = memo(function TurnStrip({ strip, round }) {
  if (!strip) return null;
  const { items, before, after } = strip;
  return <div className="tv-turns" role="status" aria-live="off">
    <span className="tv-round"><Swords aria-hidden="true" />Round {round}</span>
    {before > 0 && <span className="tv-more">+{before}</span>}
    {items.map(({ id, label, color, image, thumbnail, health, active }) =>
      <span key={id} className={`tv-turn ${health}`} aria-current={active ? 'step' : undefined}>
        <TokenAvatar size={40} badge={false} label={label} color={color} image={image} thumbnail={thumbnail} />
        {active && <span className="tv-turn-name" title={label}>{label}</span>}
      </span>)}
    {after > 0 && <span className="tv-more">+{after}</span>}
  </div>;
});

const healthIcons = { bloodied: Droplet, downed: HeartCrack, dead: Skull };

export const TokenMarks = memo(function TokenMarks({ mark }) {
  const { health, active, concentrating, conditions, exhaustion, more } = mark;
  const Health = healthIcons[health];
  if (!Health && !active && !concentrating && !conditions.length) return null;
  return <span aria-hidden="true" className={`tv-marks ${health}${active ? ' active' : ''}`}>
    {Health && <span className="tv-health"><Health /></span>}
    {concentrating && <span className="tv-concentration"><Sparkles /></span>}
    {conditions.length > 0 && <span className="tv-conditions">
      {conditions.map((id) => {
        const Icon = conditionIcons[id];
        return <span key={id} title={id}>{id === 'exhaustion' ? `E${exhaustion}` : <Icon />}</span>;
      })}
      {more > 0 && <span>+{more}</span>}
    </span>}
  </span>;
});
