import { useEffect, useState } from 'preact/hooks';
import { load } from '../map/start';
import CloudTop from './CloudTop';
import Explanation from './Explanation';
import Layout from './Layout';
import type { Columns } from './places';
import PlaceNote from './PlaceNote';
import { openState, type CloudsState, type PartProps } from './state';
import '../map/map.css';

/** The program of the page on the sea of clouds. */
export default function App({ language, texts }: Pick<PartProps, 'language' | 'texts'>) {
  const [state, setState] = useState<CloudsState>();
  /** `null` when the places did not arrive. */
  const [columns, setColumns] = useState<Columns | null>();

  useEffect(() => {
    setState(openState());
    load<Columns>('/data/above.json', (file) => file.json()).then(setColumns, () => setColumns(null));
  }, []);

  const part = state && { state, columns: columns ?? undefined, texts, language };
  return (
    <Layout
      texts={texts}
      panel={
        part && (
          <>
            <CloudTop {...part} />
            <Explanation {...part} />
          </>
        )
      }
      note={part && <PlaceNote {...part} />}
    />
  );
}
