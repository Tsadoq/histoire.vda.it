import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Language } from '../languages';
import { zoomStep } from '../map/input';
import { startMap, type NamesMap } from '../map/map';
import { grey, type ShownName } from '../map/points';
import { load, type MapState } from '../map/start';
import { smallScreen, starts, startTop } from '../map/view';
import smallAvif from '../pictures/map-small.avif';
import smallWebp from '../pictures/map-small.webp';
import wideAvif from '../pictures/map-wide.avif';
import wideWebp from '../pictures/map-wide.webp';
import type { Texts } from '../texts';
import Card from './Card';
import { openColours } from './colours';
import CutView from './CutView';
import FilterButtons from './FilterButtons';
import FilterForm from './FilterForm';
import FilterSentence from './FilterSentence';
import { filterNames, groups, valuesOf, type FilterNames } from './filter';
import Icon from './Icon';
import NameList from './NameList';
import type { RelatedColumns } from './related';
import RelatedNames, { useRelated } from './RelatedNames';
import { markRelated, useRelatedOnMap } from './relatedOnMap';
// With its ending, or a disk that ignores case gives `search.ts`.
import Search from './Search.tsx';
import { openState, type State } from './state';
import './App.css';

interface Props {
  language: Language;
  texts: Texts['names'];
  values: Pick<Texts, 'themes' | 'kinds' | 'languageGroups' | 'languageNotKnown' | 'noPoint'>;
}

/** What the map needs of `names.json`: a list for each column, with one entry for each name. */
interface MapNames {
  id: string[];
  name: string[];
  /** Without a position there is none. */
  x: (number | null)[];
  y: (number | null)[];
  height: (number | null)[];
  exactKind: number[];
  status: number[];
  words: { exactKind: string[]; status: string[] };
}

const wellKnown = new Set([
  'Aosta',
  'Courmayeur',
  'Cogne',
  'Châtillon',
  'Valtournenche',
  'Verrès',
  'La Thuile',
  'Gressoney-Saint-Jean',
  'Mont Blanc',
  'Cervino',
  'Monte Rosa',
  'Gran Paradiso',
  'Grivola',
  'Becca di Nona',
  'Mont Emilius',
]);

/**
 * The names that have a position. The best known, then municipalities, then the highest peaks come first, so they are
 * written first.
 */
function namesOnMap({ id, name, x, y, height, exactKind, status, words }: MapNames): (ShownName & { row: number })[] {
  return id
    .flatMap((id, row) => {
      const [across, down] = [x[row], y[row]];
      if (across == null || down == null) return [];
      const kind = words.exactKind[exactKind[row]!];
      const first = wellKnown.has(name[row]!) ? 20_000 : 0;
      const rank = first + (kind === 'municipality' ? 10_000 : kind === 'peak' ? height[row]! : 0);
      const approximate = words.status[status[row]!] === 'approximate';
      return [{ row, id, name: name[row]!, x: across, y: down, approximate, colour: grey, rank }];
    })
    .sort((a, b) => b.rank - a.rank);
}

/** What the parts of the page read of `names.json`. */
type Names = Parameters<typeof openState>[0] &
  FilterNames &
  MapNames &
  RelatedColumns &
  Parameters<typeof Search>[0]['names'] &
  Parameters<typeof NameList>[0]['names'] &
  Parameters<typeof Card>[0]['names'];

const wide = starts.wide.picture;

/** The program of the names page. */
export default function App({ language, texts, values }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const camera = useRef<NamesMap | undefined>(undefined);
  const [map, setMap] = useState<MapState>();
  /** `null` when the names did not arrive. */
  const [opened, setOpened] = useState<{ names: Names; state: ReturnType<typeof openState> } | null>();
  // Draws the page again after every change of the state.
  const [, setNow] = useState<State>();
  const [colours] = useState(openColours);
  const choose = useRef((_id: string) => {});
  /** The name that was pressed on the map last. */
  const pressed = useRef<string>(undefined);

  useEffect(() => {
    const chooseOnMap = (id: string) => {
      pressed.current = id;
      choose.current(id);
    };
    startMap(canvas.current!, setMap, { labels: labels.current!, choose: chooseOnMap }).then((started) => {
      camera.current = started;
    });
  }, []);

  useEffect(() => {
    load<Names>('/data/names.json', (file) => file.json()).then(
      (names) => {
        const state = openState(names);
        colours.follow(state.get());
        state.subscribe((next) => {
          colours.follow(next);
          setNow(next);
        });
        setOpened({ names, state });
      },
      () => setOpened(null),
    );
  }, []);

  const onMap = useMemo(() => opened && namesOnMap(opened.names), [opened]);
  const now = opened?.state.get();
  const found = useRelated(opened?.names, now?.view === 'related' ? now.name : undefined);
  const { related } = found;
  // A related name opens in the same view, from the map and from the card.
  choose.current = (name) => opened?.state.set({ name, ...(related?.names.includes(name) && { view: 'related' }) });

  /** Missing without a position. */
  const openName = onMap?.find(({ id }) => id === now?.name);
  const hasGround = openName && camera.current?.hasGround(openName.x, openName.y);
  const canCut = !!hasGround && map !== 'notAvailable';
  const viewUsesMap = !!now?.name && (now.view === 'related' || (canCut && now.view === 'cut'));

  useEffect(() => {
    // A name that was pressed on the map is in sight already.
    const isInSight = now?.name === pressed.current;
    pressed.current = undefined;
    // The map would go on showing the ground around the name before, unless the visitor has moved it there.
    if (now?.name && !isInSight && !viewUsesMap && !camera.current?.isMoved()) camera.current?.flyHome();
  }, [now?.name]);

  useEffect(() => {
    if (map !== 'drawn' || !now) return;
    const { names } = opened!;
    // The open name and those related to it have their points also when the filter leaves them out.
    const shown = new Set([now.name, ...(related?.names ?? []), ...filterNames(names, now).map((row) => names.id[row])]);
    const points = onMap!
      .filter(({ id }) => shown.has(id))
      .map((point) => ({ ...point, colour: colours.of(valuesOf(names, point.row)[now.colourBy]) }));
    const isFiltered = groups.some((group) => now[group].length > 0);
    camera.current?.show(markRelated(points, now.name, related, isFiltered), now.name);
    camera.current?.mute(isFiltered || viewUsesMap);
  }, [map, onMap, now, related, canCut]);
  useRelatedOnMap(map === 'drawn' ? camera.current : undefined, onMap, now?.name, related);

  useEffect(() => {
    // A panel that the visitor has opened in the meantime stays.
    if (map === 'failed' || map === 'notAvailable') opened?.state.set({ panel: opened.state.get().panel ?? 'list' });
  }, [map, opened]);

  // `notAvailable` sends the visitor to the names, so it says nothing without them.
  const problem =
    map === 'failed' ? texts.map.failed : opened === null ? texts.failed : map === 'notAvailable' && texts.map.notAvailable;

  const Filter = opened?.state.get().form === 'sentence' ? FilterSentence : FilterButtons;

  return (
    <>
      <picture>
        <source media={smallScreen} type="image/avif" srcset={smallAvif.src} />
        <source media={smallScreen} type="image/webp" srcset={smallWebp.src} />
        <source type="image/avif" srcset={wideAvif.src} />
        <img
          id="still"
          class={map === 'drawn' ? 'still replaced' : 'still'}
          style={{ '--top': `${startTop}px`, '--shape': wide.width / wide.height }}
          src={wideWebp.src}
          alt=""
          fetchpriority="high"
        />
      </picture>
      <Search {...opened} language={language} texts={texts} />
      {opened && (
        <>
          <NameList
            {...opened}
            shown={filterNames(opened.names, opened.state.get())}
            language={language}
            texts={{ ...values, names: texts }}
          />
          <FilterForm state={opened.state} texts={texts.filter.form} />
          <Filter {...opened} paint={colours.paint} language={language} texts={{ ...values, names: texts }} />
        </>
      )}
      <canvas
        ref={canvas}
        class={map === 'drawn' ? 'map drawn' : 'map'}
        {...(map === 'drawn' && { role: 'application', 'aria-label': texts.map.label, tabIndex: 0 })}
      />
      <div class="map-focus" />
      <div ref={labels} class="map-labels" hidden={map !== 'drawn'} aria-hidden="true" />
      {map === 'drawn' && (
        <div class="map-buttons glass">
          <button aria-label={texts.map.closer} onClick={() => camera.current!.flyBy({ closer: zoomStep })}>
            <Icon path="M10 3v14M3 10h14" />
          </button>
          <button aria-label={texts.map.farther} onClick={() => camera.current!.flyBy({ closer: 1 / zoomStep })}>
            <Icon path="M3 10h14" />
          </button>
          <button
            aria-label={texts.map.wholeValley}
            onClick={() => {
              opened?.state.set({ name: undefined });
              camera.current!.flyHome();
            }}
          >
            <Icon path="M2 7V2h5M13 2h5v5M18 13v5h-5M7 18H2v-5" />
          </button>
        </div>
      )}
      {problem && (
        <p class="map-message glass" role="alert">
          {problem}
        </p>
      )}
      {opened && (
        <Card
          {...opened}
          language={language}
          texts={{ ...values, names: texts }}
          hasGround={hasGround}
          cut={canCut && <CutView map={camera.current!} name={openName!} texts={texts.cut} />}
        >
          <RelatedNames
            {...found}
            names={opened.names}
            texts={texts}
            language={language}
            open={choose.current}
          />
        </Card>
      )}
    </>
  );
}
