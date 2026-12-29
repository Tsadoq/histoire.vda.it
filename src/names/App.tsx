import { useEffect, useRef, useState } from 'preact/hooks';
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

/** The program of the names page. */
export default function App({ texts }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [map, setMap] = useState<MapState>();

  useEffect(() => {
    startMap(canvas.current!, setMap);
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
      <canvas ref={canvas} class={map === 'drawn' ? 'map drawn' : 'map'} />
      {(map === 'failed' || map === 'notAvailable') && (
        <p class="map-message glass" role="alert">
          {texts.map[map]}
        </p>
      )}
    </>
  );
}
