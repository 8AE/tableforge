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

export const spellEnded = (effect, spell) => roundsRemaining(effect, spell) === 0;
export const followsCaster = (effect, board, spec) =>
  spec.shape === 'emanation' && board.tokens?.find(({ id }) => id === effect.casterId);

export function spellOccluderKind(spell) {
  if (spell.magicalDarkness) return 'magical_darkness';
  const kind = spell.blocks_vision;
  return ['heavily_obscured', 'opaque', 'opaque_one_way'].includes(kind) ? kind : null;
}

export function spellVisibleToTvAudience(effect, spell, board, seenTokenIds) {
  if (!spellVisible(effect, spell)) return false;
  const spec = effect.variant === 'alt' && spell.area.alt?.shape ? spell.area.alt : spell.area;
  const caster = followsCaster(effect, board, spec);
  return !caster || (caster.layer !== 'dm' && caster.visible !== false && (
    (caster.layer === 'player' && caster.visionEnabled !== false)
    || (seenTokenIds ? seenTokenIds.has(caster.id) : !caster.invisible)
  ));
}

export function spellVisibleOnTv(effect, spell, board, phase = 'spent', seenTokenIds) {
  if (spellEnded(effect, spell) || !spellVisibleToTvAudience(effect, spell, board, seenTokenIds)) return false;
  return phase !== 'spent' || spell.duration.kind !== 'instant' || effect.pinned === true;
}

export function normalizeSpellRound(round) {
  return Number.isSafeInteger(round) && round >= 1 ? round : 1;
}

export function normalizeSpellInspectorFields(effect, { fixedFamily = false } = {}) {
  const { family, roundsLeft, endedRound, concentration } = effect;
  const validRounds = Number.isSafeInteger(roundsLeft) && roundsLeft >= 0;
  return {
    ...(!fixedFamily && spellFamilies.includes(family) ? { family } : {}),
    ...(Object.hasOwn(effect, 'roundsLeft') ? { roundsLeft: validRounds ? roundsLeft : 0 } : {}),
    ...(roundsLeft === 0 && Number.isSafeInteger(endedRound) && endedRound >= 1 ? { endedRound } : {}),
    ...(typeof concentration === 'boolean' ? { concentration } : {}),
  };
}
