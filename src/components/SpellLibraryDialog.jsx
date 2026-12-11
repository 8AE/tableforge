import React, { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, EyeOff, Footprints, Search, Star, WandSparkles } from 'lucide-react';
import { useSpellMotion } from '../hooks/useSpellMotion.js';
import { areaSpec, formatAreaSize } from '../lib/spellGeometry.js';
import { SPELL_ATTRIBUTION, spells } from '../lib/spellLibrary.js';
import {
  boardSpellIds, filterLibrarySpells, indexLibrarySpells, levelLabel, libraryFamilyLabel,
  libraryFilterGroups, libraryFilterLabel, libraryTabCounts, loadSpellFavorites,
  saveSpellFavorites, toggleSpellFavorite, unsureSummary,
} from '../lib/spellLibraryFilters.js';
import { familyLabel } from '../lib/spellState.js';
import { Dialog, DialogHeader } from './Dialog.jsx';
import { familyColors } from './SpellEffectsLayer.jsx';
import { SpellLibraryPreview } from './SpellLibraryPreview.jsx';

const tabs = [['all', 'All spells'], ['favorites', 'Favorites'], ['board', 'On this board']];
const groups = libraryFilterGroups(spells);
const spellIndex = indexLibrarySpells(spells);
const empty = [];
const searchLabel = 'Search spells by name, damage type, or shape...';

function SpellTabs({ id, tab, counts, onChange }) {
  return (
    <div className="spell-library-tabs" role="tablist" aria-label="Spell collections"
      onKeyDown={(event) => {
        const buttons = [...event.currentTarget.querySelectorAll('[role=tab]')];
        const index = buttons.indexOf(event.target);
        const next = {
          ArrowLeft: (index + buttons.length - 1) % buttons.length, ArrowRight: (index + 1) % buttons.length,
          Home: 0, End: buttons.length - 1,
        }[event.key];
        if (next === undefined || index < 0) return;
        event.preventDefault();
        buttons[next].focus();
        buttons[next].click();
      }}>
      {tabs.map(([key, label]) => (
        <button key={key} id={`${id}-${key}`} type="button" className="tab" role="tab"
          aria-controls={`${id}-panel`} aria-selected={tab === key} tabIndex={tab === key ? 0 : -1}
          onClick={() => onChange(key)}>{label} <span>{counts[key]}</span></button>
      ))}
    </div>
  );
}

function FilterChip({ group, values, open, onOpen, onChange }) {
  const id = useId();
  const trigger = useRef(null);
  const list = useRef(null);
  const options = group.single ? [{ value: null, label: 'Any' }, ...group.options] : group.options;
  useEffect(() => {
    if (open) (list.current.querySelector('[aria-selected=true]') || list.current.firstElementChild)?.focus();
  }, [open]);
  const close = () => {
    trigger.current.focus();
    onOpen(null);
  };
  return (
    <div className="spell-library-filter"
      onBlur={(event) => {
        if (open && !event.currentTarget.contains(event.relatedTarget)) onOpen(null);
      }}
      onKeyDown={(event) => {
        if (!open) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
          return;
        }
        const items = [...list.current.children];
        const index = items.indexOf(event.target);
        const next = {
          ArrowUp: (index + items.length - 1) % items.length, ArrowDown: (index + 1) % items.length,
          Home: 0, End: items.length - 1,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        items[next].focus();
      }}>
      <button ref={trigger} type="button" className="spell-library-chip"
        aria-label={values.length && group.key !== 'level' ? `${group.label}: ${libraryFilterLabel(group, values)}` : undefined}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined}
        data-active={values.length > 0} onClick={() => onOpen(open ? null : group.key)}>
        {libraryFilterLabel(group, values)} <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && <div className="spell-library-filter-popover">
        <div ref={list} id={id} role="listbox" aria-label={group.label} aria-multiselectable={!group.single || undefined}>
          {options.map(({ value, label }, index) => {
            const checked = value === null ? !values.length : values.includes(value);
            return <button key={label} type="button" role="option" aria-selected={checked}
              tabIndex={index === 0 ? 0 : -1} onClick={() => {
                if (group.single) {
                  onChange(value === null ? [] : [value]);
                  close();
                } else {
                  onChange(checked ? values.filter((item) => item !== value) : [...values, value]);
                }
              }}>
              <span aria-hidden="true">{checked ? '✓' : ''}</span>{label}
            </button>;
          })}
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => { onChange([]); close(); }}>Clear</button>
      </div>}
    </div>
  );
}

function FamilyTag({ family }) {
  return <span className="spell-library-tag spell-library-family" style={familyColors(family)}>
    <span className="spell-family-dot" aria-hidden="true" />{libraryFamilyLabel(family)}
  </span>;
}

const SpellCard = memo(function SpellCard({ spell, selected, animated }) {
  const notes = unsureSummary(spell);
  return (
    <div className="spell-library-card" role="gridcell" tabIndex={selected ? 0 : -1}
      data-spell-id={spell.id} aria-label={spell.name} aria-selected={selected}
      aria-description={notes || undefined}>
      <SpellLibraryPreview spell={spell} animated={animated} />
      <div className="spell-library-card-meta">
        <strong>{spell.name}</strong>
        <small>{levelLabel(spell.level)} · {formatAreaSize(spell)}</small>
        <div className="spell-library-tags">
          <FamilyTag family={spell.effect.family} />
          {spell.concentration && <span className="spell-library-tag" title="Concentration">C</span>}
          {!spell.effect.visible_to_players_default && <span className="spell-library-tag" title="Hidden from players by default"><EyeOff size={12} /></span>}
          {spell.difficult_terrain && <span className="spell-library-tag" title="Difficult terrain"><Footprints size={12} /></span>}
          {notes && <span className="spell-library-tag spell-library-warning" title={notes}>Unsure</span>}
        </div>
      </div>
    </div>
  );
});

function SpellGrid({ results, selected, onSelect, onPick, allowMotion }) {
  const scroll = useRef(null);
  const [columns, setColumns] = useState(4);
  const [visible, setVisible] = useState(() => new Set());
  useEffect(() => {
    const root = scroll.current;
    const resize = () => setColumns(Math.max(1, Math.min(4, Math.floor(root.clientWidth / 168))));
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const root = scroll.current;
    const active = root.querySelector('[aria-selected="true"]');
    if (!active) return;
    const frame = root.getBoundingClientRect();
    const card = active.getBoundingClientRect();
    if (card.top < frame.top || card.bottom > frame.bottom) root.scrollTop += card.top - frame.top - 3;
  }, [results, columns]);
  useEffect(() => {
    if (!allowMotion || typeof IntersectionObserver === 'undefined') return undefined;
    const root = scroll.current;
    let observing = true;
    const observer = new IntersectionObserver((entries) => {
      if (!observing) return;
      setVisible((current) => {
        const next = new Set(current);
        for (const { target, isIntersecting } of entries) {
          if (isIntersecting) next.add(target.dataset.spellId);
          else next.delete(target.dataset.spellId);
        }
        return next;
      });
    }, { root });
    root.querySelectorAll('[data-spell-id]').forEach((card) => observer.observe(card));
    return () => {
      observing = false;
      observer.disconnect();
      setVisible(new Set());
    };
  }, [results, columns, allowMotion]);

  const cardIn = (event) => event.target.closest('[data-spell-id]');
  const rows = [];
  for (let i = 0; i < results.length; i += columns) rows.push(results.slice(i, i + columns));
  return (
    <div ref={scroll} className="spell-library-grid" role="grid" aria-label="Spell results" aria-colcount={columns}
      style={{ '--spell-library-columns': columns }}
      onFocus={(event) => {
        const card = cardIn(event);
        if (card) onSelect(card.dataset.spellId);
      }}
      onClick={(event) => cardIn(event)?.focus()}
      onDoubleClick={(event) => {
        const card = cardIn(event);
        if (card) onPick(card.dataset.spellId);
      }}
      onKeyDown={(event) => {
        const card = cardIn(event);
        if (!card) return;
        const cards = [...event.currentTarget.querySelectorAll('[data-spell-id]')];
        const index = cards.indexOf(card);
        const col = index % columns;
        const next = {
          ArrowLeft: col > 0 ? index - 1 : index,
          ArrowRight: col < columns - 1 ? index + 1 : index,
          ArrowUp: index >= columns ? index - columns : index,
          ArrowDown: index + columns,
          Home: 0, End: cards.length - 1,
        }[event.key];
        if (next !== undefined) {
          event.preventDefault();
          cards[next]?.focus();
        } else if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          if (event.key === 'Enter') onPick(card.dataset.spellId);
          else onSelect(card.dataset.spellId);
        }
      }}>
      {rows.map((row) => <div key={row[0].id} role="row" className="spell-library-grid-row">
        {row.map((spell) => <SpellCard key={spell.id} spell={spell} selected={selected === spell.id}
          animated={allowMotion && visible.has(spell.id)} />)}
      </div>)}
    </div>
  );
}

function placementDefaults(spell) {
  return { spellId: spell.id, variant: 'main', visibleToPlayers: Boolean(spell.effect.visible_to_players_default), pinned: false };
}

function originText(spell, spec) {
  if (spec.origin === 'object') return 'An object within range';
  return {
    self: 'Self', touched_creature: 'A creature you touch', target_creature: 'A target creature',
    object_in_range: 'An object within range',
  }[spell.origin] ?? (spell.range_ft ? `A point within ${spell.range_ft} ft` : 'A point within range');
}

const movement = {
  fixed: 'No', moves_with_caster: 'With the caster', movable: 'Can be moved',
  drifts: 'Drifts', attached_to_creature: 'With the affected creature',
};

function SpellDetail({ spell, placement, onChange, favorite, onFavorite, onPick, allowMotion }) {
  const spec = areaSpec(spell, { variant: placement.variant });
  const instant = spell.duration.kind === 'instant';
  const facts = [
    ['Area', `${spec.ring ? 'Ring' : familyLabel(spec.shape)} · ${formatAreaSize(spec)}`],
    ['Origin', originText(spell, spec)],
    ['Duration', instant ? 'Instant · fades after 1.5 s' : spell.duration.text],
    ['Damage', spell.damage_types.map(familyLabel).join(', ') || 'None'],
    ['Moves', spec.anchor === 'moves with the object' ? 'With the object' : movement[spell.anchor]],
    ['Effect', <FamilyTag family={spell.effect.family} />],
  ];
  return (
    <section className="spell-library-detail" aria-label="Spell details">
      <div className="spell-library-detail-body">
        <span className="spell-library-caption">Spell</span>
        <SpellLibraryPreview spell={spell} variant={placement.variant} animated={allowMotion} detail />
        <header>
          <h3>{spell.name}</h3>
          <p>{levelLabel(spell.level)} · {spell.school} · {spell.srd ? 'SRD 5.2' : 'PHB 2024 (non-SRD)'}</p>
        </header>
        {spell.area.alt && <div className="segmented spell-library-variants" role="group" aria-label="Area variant">
          {['main', 'alt'].map((variant) => {
            const area = areaSpec(spell, { variant });
            const label = area.ring ? area.role || 'Ring' : familyLabel(area.shape);
            return <button key={variant} type="button" className="segment" aria-pressed={variant === placement.variant}
              onClick={() => onChange({ variant })}>{label}</button>;
          })}
        </div>}
        <dl className="spell-library-facts">
          {facts.map(([label, value]) => <React.Fragment key={label}><dt>{label}</dt><dd>{value}</dd></React.Fragment>)}
        </dl>
        {spell.unsure?.length > 0 && <div className="spell-library-notes spell-library-warning">
          <strong><AlertTriangle size={14} aria-hidden="true" /> Unsure</strong>
          <ul>{spell.unsure.map((note) => <li key={note}>{note}</li>)}</ul>
        </div>}
        {spell.srd && <details className="spell-library-attribution"><summary>SRD 5.2 attribution</summary><p>{SPELL_ATTRIBUTION}</p></details>}
        <div className="spell-placement-toggles">
          <label className="spell-placement-toggle">
            <span>Players see this effect<small>Shown where their tokens can see it</small></span>
            <input type="checkbox" className="toggle" checked={placement.visibleToPlayers}
              onChange={(event) => onChange({ visibleToPlayers: event.target.checked })} />
          </label>
          {instant && <label className="spell-placement-toggle">
            <span>Keep on the board<small>Pin instead of fading out</small></span>
            <input type="checkbox" className="toggle" checked={placement.pinned}
              onChange={(event) => onChange({ pinned: event.target.checked })} />
          </label>}
        </div>
      </div>
      <div className="dialog-footer spell-library-footer">
        <button type="button" className="btn btn-secondary" aria-pressed={favorite} onClick={onFavorite}>
          <Star size={16} fill={favorite ? 'currentColor' : 'none'} /> Favorite
        </button>
        <button type="button" className="btn btn-primary" onClick={() => onPick(spell.id)}>
          <WandSparkles size={16} /> Place on board
        </button>
      </div>
    </section>
  );
}

export function SpellLibraryDialog({ effects, motion, opener, onClose, onPick }) {
  const id = useId();
  const [tab, setTab] = useState('all');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState({});
  const [openFilter, setOpenFilter] = useState(null);
  const [favorites, setFavorites] = useState(() => loadSpellFavorites(window.localStorage));
  const [selected, setSelected] = useState(null);
  const [draft, setDraft] = useState(null);
  const { mode } = useSpellMotion(motion, true);
  const onBoard = useMemo(() => boardSpellIds(effects), [effects]);
  const counts = useMemo(() => libraryTabCounts(spells, favorites, onBoard), [favorites, onBoard]);
  const tabIds = tab === 'favorites' ? favorites : tab === 'board' ? onBoard : undefined;
  const results = useMemo(() => filterLibrarySpells(spellIndex, query, filters, tabIds), [query, filters, tabIds]);
  const spell = results.find(({ id }) => id === selected) || results[0];
  const placement = spell && (draft?.spellId === spell.id ? draft : placementDefaults(spell));
  const pick = (spellId) => {
    const item = results.find(({ id }) => id === spellId);
    if (item) onPick(placement?.spellId === spellId ? placement : placementDefaults(item));
  };
  const clear = () => { setQuery(''); setFilters({}); setOpenFilter(null); };

  return (
    <Dialog labelledBy={`${id}-title`} className="spell-library-dialog" dismissOnScrim returnFocusTo={opener} onClose={onClose}>
      <DialogHeader title="Spell Library" caption={`${counts.all} area spells · D&D 2024 rules`}
        titleId={`${id}-title`} closeLabel="Close spell library" onClose={onClose}>
        <SpellTabs id={id} tab={tab} counts={counts} onChange={(key) => { setTab(key); setOpenFilter(null); }} />
      </DialogHeader>
      <div className="spell-library-body" id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab}`}>
        <div className="spell-library-browser">
          <label className="spell-search spell-library-search"><Search size={16} aria-hidden="true" />
            <input autoFocus type="search" aria-label="Search spells" placeholder={searchLabel}
              value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <div className="spell-library-filters">
            {groups.map((group) => <FilterChip key={group.key} group={group} values={filters[group.key] ?? empty}
              open={openFilter === group.key} onOpen={setOpenFilter}
              onChange={(values) => setFilters((current) => ({ ...current, [group.key]: values }))} />)}
            <span className="spell-library-count" role="status">{results.length} {results.length === 1 ? 'spell' : 'spells'}</span>
          </div>
          {results.length ? <SpellGrid results={results} selected={spell.id}
            onSelect={(spellId) => {
              setSelected(spellId);
              if (draft?.spellId !== spellId) setDraft(null);
            }} onPick={pick} allowMotion={mode === 'full'} /> :
            <div className="spell-library-empty">
              <p>{query.trim() || Object.values(filters).some((values) => values.length) ? 'No spells match your filters.'
                : tab === 'favorites' ? 'No favorite spells yet.' : 'No spells on this board yet.'}</p>
              <button type="button" className="btn btn-secondary" onClick={(event) => {
                clear();
                event.currentTarget.closest('.spell-library-browser').querySelector('input').focus();
              }}>Clear filters</button>
            </div>}
        </div>
        {spell && <SpellDetail key={spell.id} spell={spell} placement={placement} allowMotion={mode === 'full'}
          onChange={(patch) => setDraft({ ...placement, ...patch })} favorite={favorites.has(spell.id)}
          onFavorite={() => {
            const next = toggleSpellFavorite(favorites, spell.id);
            saveSpellFavorites(window.localStorage, next);
            setFavorites(next);
            if (tab === 'favorites') document.getElementById(`${id}-favorites`)?.focus();
          }} onPick={pick} />}
      </div>
    </Dialog>
  );
}
