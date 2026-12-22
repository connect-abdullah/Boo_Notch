import { memo, useMemo, useState } from 'react';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Button } from '@astryxdesign/core/Button';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import type { AppState, HolidayOutfit } from '../../shared/types';
import { GALLERY, GALLERY_GROUPS, look, OUTFITS, searchCompanions } from '../../core/companion';
import { CompanionFace } from '../components/Companion';
import { act } from '../api';
import './companions.css';

/** The chosen companion, its name and outfits stay on the left; the searchable gallery scrolls on the right. */
export function CompanionPage({ s }: { s: AppState }) {
  const c = s.companion;
  const [name, setName] = useState(c.name);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<string | null>(null);
  const results = useMemo(() => searchCompanions(query, group), [query, group]);
  const chosen = look(c.appearanceID);

  return (
    <div className="cp">
      <div className="cp-chosen">
        <div className="cp-preview" style={{ background: `${chosen.color}29` }}>
          <CompanionFace lookID={c.appearanceID} size={96} outfit={c.outfit} mood={c.mood} />
          <Text type="body" weight="semibold">{chosen.title}</Text>
        </div>
        <TextInput label="Name" value={name} onChange={(v: string) => setName(v.slice(0, 24))} onEnter={() => void act.setCompanionName(name)} />
        <Button label="Save name" variant="secondary" size="sm" isDisabled={!name.trim() || name === c.name} onClick={() => void act.setCompanionName(name)} />
        <Text type="body" weight="semibold">Outfit</Text>
        <div className="cp-outfits">
          {OUTFITS.map((o) => <Tile key={o.id} lookID={c.appearanceID} outfit={o.id} title={o.title} size={32} selected={c.outfit === o.id} onPick={pickOutfit} />)}
        </div>
        <Switch label="Dress up for holidays" value={s.preferences.holidayOutfits} onChange={(v: boolean) => void act.setPreference('holidayOutfits', v)} />
      </div>
      <div className="cp-gallery">
        <TextInput label="Search companions" isLabelHidden placeholder={`Search ${GALLERY.length} companions`} value={query} onChange={(v: string) => setQuery(v)} />
        <div className="cp-chips" role="group" aria-label="Category">
          {[null, ...GALLERY_GROUPS].map((g) => (
            <Button key={g ?? 'all'} label={g ?? 'All'} size="sm" variant={group === g ? 'primary' : 'ghost'} aria-pressed={group === g} onClick={() => setGroup(g)} />
          ))}
        </div>
        {results.length === 0 ? <Text type="body" color="secondary">No companions match “{query}”.</Text> : (
          <div className="cp-grid" key={group ?? 'all'}>
            {results.map((l) => <Tile key={l.id} lookID={l.id} title={l.title} size={48} selected={c.appearanceID === l.id} onPick={pickLook} />)}
          </div>
        )}
        <Text type="supporting" color="secondary">Pixel companions are from Pixel It Up (shipkaro.dev/pixels) by Wajahat Karim, MIT License.</Text>
      </div>
    </div>
  );
}

const pickLook = (id: string) => void act.setCompanionLook(id as AppState['companion']['appearanceID']);
const pickOutfit = (_look: string, outfit?: HolidayOutfit) => void act.setOutfit(outfit ?? 'none');

/** Still until pointed at, so a full gallery costs nothing to keep open. */
const Tile = memo(function Tile({ lookID, outfit, title, size, selected, onPick }: {
  lookID: string; outfit?: HolidayOutfit; title: string; size: number; selected: boolean; onPick: (look: string, outfit?: HolidayOutfit) => void;
}) {
  const [hover, setHover] = useState(false);
  return (
    <button className={`cp-tile ${outfit ? 'hat' : ''}`} aria-pressed={selected} title={title} onClick={() => onPick(lookID, outfit)}
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <CompanionFace lookID={lookID} size={size} outfit={outfit} blinks={false} excited={hover} />
      <span>{title}</span>
    </button>
  );
});
