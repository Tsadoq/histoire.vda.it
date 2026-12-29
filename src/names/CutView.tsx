import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { NamesMap } from '../map/map';
import type { ShownName } from '../map/points';
import type { Texts } from '../texts';
import { useFreePart } from './relatedOnMap';
import './CutView.css';

interface Props {
  map: NamesMap;
  /** The open name, which has ground. Another one needs a new view. */
  name: ShownName;
  texts: Texts['names']['cut'];
}

const degree = Math.PI / 180;

/** Opens the ground at the name as long as it shows, and lets the visitor turn the cut in the card. */
export default function CutView({ map, name, texts }: Props) {
  const [degrees, setDegrees] = useState(0);
  /** Where the slider was when a finger came down on it. */
  const before = useRef(0);
  const slider = useRef<HTMLLabelElement>(null);

  useLayoutEffect(() => {
    setDegrees(Math.round(map.openCut(name) / degree));
    // On a small phone it would begin below what shows of the card, and nothing would tell of it.
    const card = slider.current!.closest('.card-content')!;
    card.scrollTop += Math.max(0, slider.current!.getBoundingClientRect().bottom - card.getBoundingClientRect().bottom);
    return () => {
      map.closeCut();
      card.scrollTop = 0;
    };
  }, []);
  useFreePart(map, map.faceCut, []);

  const turn = (degrees: number) => {
    setDegrees(degrees);
    map.openCut(name, degrees * degree);
    map.fly({ azimuth: degrees * degree }, 400);
  };

  return (
    <>
      <label ref={slider} class="cut-turn">
        {texts.turn}
        <input
          type="range"
          min={-180}
          max={180}
          value={degrees}
          aria-valuetext={`${degrees}°`}
          onInput={({ currentTarget }) => turn(currentTarget.valueAsNumber)}
          onPointerDown={() => (before.current = degrees)}
          // The finger scrolls the card.
          onPointerCancel={() => turn(before.current)}
        />
      </label>
      {name.approximate && <p class="card-note">{texts.approximate}</p>}
    </>
  );
}
