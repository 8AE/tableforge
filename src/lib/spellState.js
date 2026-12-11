export const spellFamilies = [
  'fire', 'cold', 'lightning', 'thunder', 'acid', 'poison', 'necrotic', 'radiant',
  'force', 'psychic', 'physical', 'control', 'healing', 'ward', 'darkness', 'obscure',
];

export const familyLabel = (family) => family[0].toUpperCase() + family.slice(1);
export const fixedSpellFamily = (spell) => spell.magicalDarkness || spell.effect.render_mode === 'occluder';
export const spellFamily = (effect, spell) => !fixedSpellFamily(spell) && spellFamilies.includes(effect.family)
  ? effect.family : spell.effect.family;
export const spellVisible = (effect, spell) => effect.visibleToPlayers ?? spell.effect.visible_to_players_default;
export const spellDuration = (spell) => spell?.duration.kind !== 'instant' && spell?.duration.rounds > 0
  ? spell.duration.rounds : undefined;
export const roundsRemaining = (effect, spell) => {
  const duration = spellDuration(spell);
  return duration === undefined ? undefined : Math.min(effect.roundsLeft ?? duration, duration);
};

export function normalizeSpellRound(round) {
  return Number.isSafeInteger(round) && round >= 1 ? round : 1;
}

export function normalizeSpellInspectorFields({ family, roundsLeft, concentration }) {
  return {
    ...(spellFamilies.includes(family) ? { family } : {}),
    ...(Number.isSafeInteger(roundsLeft) && roundsLeft >= 0 ? { roundsLeft } : {}),
    ...(typeof concentration === 'boolean' ? { concentration } : {}),
  };
}
