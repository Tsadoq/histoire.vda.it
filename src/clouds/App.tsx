import { useEffect, useRef, useState } from 'preact/hooks';
import MapButtons from '../map/MapButtons';
import MapMessage from '../map/MapMessage';
import { load, type MapState } from '../map/start';
import CloudTop from './CloudTop';
import Explanation from './Explanation';
import Layout from './Layout';
import { startClouds, type CloudsMap } from './map';
import { readPlaces, type Columns } from './places';
import PlaceNote from './PlaceNote';
import { openState, type CloudsState, type PartProps } from './state';
import '../map/map.css';

/** The program of the page on the sea of clouds. */
export default function App({ language, texts }: Pick<PartProps, 'language' | 'texts'>) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<CloudsState>();
  /** `null` when the places did not arrive. */
  const [columns, setColumns] = useState<Columns | null>();
  const [clouds, setClouds] = useState<CloudsMap>();
  const [map, setMap] = useState<MapState>();

  useEffect(() => {
    const state = openState();
    setState(state);
    const choose = (place: string) => state.set({ place });
    startClouds(canvas.current!, setMap, { labels: labels.current!, state, choose }).then(setClouds);
    load<Columns>('/data/above.json', (file) => file.json()).then(setColumns, () => setColumns(null));
  }, []);

  useEffect(() => {
    if (columns) clouds?.show(readPlaces(columns));
  }, [clouds, columns]);

  const part = state && { state, columns: columns ?? undefined, texts, language };
  return (
    <Layout
      texts={texts}
      map={
        <>
          {/* Before the names, or Tab would have to go through all of them first. */}
          {map === 'drawn' && clouds && (
            <MapButtons
              texts={texts.map}
              zoom={(closer) => clouds.flyBy({ closer })}
              showWholeValley={() => clouds.flyHome()}
            />
          )}
          <canvas
            ref={canvas}
            class={map === 'drawn' ? 'map drawn' : 'map'}
            {...(map === 'drawn' && { role: 'application', 'aria-label': texts.map.label, tabIndex: 0 })}
          />
          <div class="map-focus" />
          <div ref={labels} class="map-labels" hidden={map !== 'drawn'} />
        </>
      }
      panel={
        part && (
          <>
            <CloudTop {...part} />
            <Explanation {...part} />
          </>
        )
      }
      note={part && <PlaceNote {...part} />}
      message={<MapMessage map={map} isEmpty={columns === null} texts={texts} />}
    />
  );
}
