import { useEffect, useRef, useState } from 'preact/hooks';
import type { Camera } from '../map/camera';
import { zoomStep } from '../map/input';
import { startMap, type MapState } from '../map/map';
import { smallScreen, startTop } from '../map/view';
import smallAvif from '../pictures/map-small.avif';
import smallWebp from '../pictures/map-small.webp';
import wideAvif from '../pictures/map-wide.avif';
import wideWebp from '../pictures/map-wide.webp';
import type { Texts } from '../texts';
import './App.css';

interface Props {
  texts: Pick<Texts['names'], 'map'>;
}

const Icon = ({ path }: { path: string }) => (
  <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
    <path d={path} />
  </svg>
);

/** The program of the names page. */
export default function App({ texts }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const camera = useRef<Camera | undefined>(undefined);
  const [map, setMap] = useState<MapState>();

  useEffect(() => {
    startMap(canvas.current!, setMap).then((started) => {
      camera.current = started;
    });
  }, []);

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
      {(map === 'failed' || map === 'notAvailable') && (
        <p class="map-message glass" role="alert">
          {texts.map[map]}
        </p>
      )}
    </>
  );
}
