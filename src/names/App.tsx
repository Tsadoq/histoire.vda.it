import { useEffect, useRef, useState } from 'preact/hooks';
import type { Language } from '../languages';
import type { Camera } from '../map/camera';
import { zoomStep } from '../map/input';
import { load, startMap, type MapState } from '../map/map';
import { smallScreen, startTop } from '../map/view';
import smallAvif from '../pictures/map-small.avif';
import smallWebp from '../pictures/map-small.webp';
import wideAvif from '../pictures/map-wide.avif';
import wideWebp from '../pictures/map-wide.webp';
import type { Texts } from '../texts';
import Card from './Card';
import FilterButtons from './FilterButtons';
import type { FilterNames } from './filter';
import Icon from './Icon';
// With its ending, or a disk that ignores case gives `search.ts`.
import Search from './Search.tsx';
import { openState, type State } from './state';
import './App.css';

interface Props {
  language: Language;
  texts: Texts['names'];
  values: Pick<Texts, 'themes' | 'kinds' | 'languageGroups' | 'languageNotKnown'>;
}

/** What the parts of the page read of `names.json`. */
type Names = Parameters<typeof openState>[0] &
  FilterNames &
  Parameters<typeof Search>[0]['names'] &
  Parameters<typeof Card>[0]['names'];

/** The program of the names page. */
export default function App({ language, texts, values }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const camera = useRef<Camera | undefined>(undefined);
  const [map, setMap] = useState<MapState>();
  /** `null` when the names did not arrive. */
  const [opened, setOpened] = useState<{ names: Names; state: ReturnType<typeof openState> } | null>();
  // Draws the page again after every change of the state.
  const [, setNow] = useState<State>();

  useEffect(() => {
    startMap(canvas.current!, setMap).then((started) => {
      camera.current = started;
    });
  }, []);

  useEffect(() => {
    load<Names>('/data/names.json', (file) => file.json()).then(
      (names) => {
        const state = openState(names);
        state.subscribe(setNow);
        setOpened({ names, state });
      },
      () => setOpened(null),
    );
  }, []);

  // `notAvailable` sends the visitor to the names, so it says nothing without them.
  const problem =
    map === 'failed' ? texts.map.failed : opened === null ? texts.failed : map === 'notAvailable' && texts.map.notAvailable;

  return (
    <>
      <picture>
        <source media={smallScreen} type="image/avif" srcset={smallAvif.src} />
        <source media={smallScreen} type="image/webp" srcset={smallWebp.src} />
        <source type="image/avif" srcset={wideAvif.src} />
        <img
          class={map === 'drawn' ? 'still replaced' : 'still'}
          style={{ top: startTop, height: `calc(100% - ${startTop}px)` }}
          src={wideWebp.src}
          alt=""
          fetchpriority="high"
        />
      </picture>
      <Search {...opened} language={language} texts={texts} />
      {opened && <FilterButtons {...opened} language={language} texts={{ ...values, names: texts }} />}
      <canvas
        ref={canvas}
        class={map === 'drawn' ? 'map drawn' : 'map'}
        {...(map === 'drawn' && { role: 'application', 'aria-label': texts.map.label, tabIndex: 0 })}
      />
      <div class="map-focus" />
      {map === 'drawn' && (
        <div class="map-buttons glass">
          <button aria-label={texts.map.closer} onClick={() => camera.current!.flyBy({ closer: zoomStep })}>
            <Icon path="M10 3v14M3 10h14" />
          </button>
          <button aria-label={texts.map.farther} onClick={() => camera.current!.flyBy({ closer: 1 / zoomStep })}>
            <Icon path="M3 10h14" />
          </button>
          <button aria-label={texts.map.wholeValley} onClick={() => camera.current!.flyHome()}>
            <Icon path="M2 7V2h5M13 2h5v5M18 13v5h-5M7 18H2v-5" />
          </button>
        </div>
      )}
      {problem && (
        <p class="map-message glass" role="alert">
          {problem}
        </p>
      )}
      {opened && <Card {...opened} language={language} texts={{ ...values, names: texts }} />}
    </>
  );
}
