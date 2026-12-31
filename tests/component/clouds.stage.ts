// Runs in the browser: parts of the page on the sea of clouds by themselves, in its layout, with what the test gives.
import { h, render } from 'preact';
import CloudTop from '../../src/clouds/CloudTop';
import Explanation from '../../src/clouds/Explanation';
import Layout from '../../src/clouds/Layout';
import type { Columns } from '../../src/clouds/places';
import PlaceNote from '../../src/clouds/PlaceNote';
import { openState, type CloudsState, type State } from '../../src/clouds/state';
import type { Language } from '../../src/languages';
import { texts } from '../../src/texts';

const inPanel = { CloudTop, Explanation };
export type PartName = keyof typeof inPanel | 'PlaceNote';

let state: CloudsState;

/** In place of the map: a button for each place, as the map has one for each name that it writes. */
const namesOf = ({ id, name }: Columns) =>
  h(
    'div',
    { class: 'map-labels', style: 'position: absolute; top: 80px; left: 8px; pointer-events: auto' },
    // `map.css` puts all names on one spot, from where the page moves each to its place.
    id.map((place, row) => h('button', { style: 'position: static', onClick: () => state.set({ place }) }, name[row])),
  );

/**
 * Shows the parts with the state that the address and the settings of the device give, changed by `given`. As on the
 * page, they are drawn without the places first.
 */
export async function show(language: Language, parts: PartName[], columns: Columns | undefined, given: Partial<State>) {
  state = openState();
  state.set(given);
  const box = document.createElement('div');
  box.style.display = 'contents';
  document.querySelector('.map-credit')!.before(box);
  await document.fonts.ready;
  const draw = (columns?: Columns) => {
    const own = { state, columns, texts: texts[language].clouds, language };
    render(
      h(Layout, {
        texts: own.texts,
        map: columns && namesOf(columns),
        panel: (['CloudTop', 'Explanation'] as const).map((name) => parts.includes(name) && h(inPanel[name], own)),
        note: parts.includes('PlaceNote') && h(PlaceNote, own),
      }),
      box,
    );
  };
  draw();
  if (columns) draw(columns);
}

export const get = () => state.get();
export const set = (change: Partial<State>) => state.set(change);
