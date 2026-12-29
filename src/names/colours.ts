import { grey } from '../map/points';
import { groups, nothing, type Group } from './filter';
import type { State } from './state';

/**
 * Red, blue, ochre, green, rose, navy, teal and wine, in the order in which they are given. Every two stay apart
 * without red or green cones too, as a test measures, so change none by eye.
 */
const palette = ['#c8102e', '#1f6fd1', '#bd8000', '#187a53', '#bd4584', '#172a70', '#2a95b0', '#651034'];
/** On these two white text would be too faint. */
const inkOn = ['#bd8000', '#2a95b0'];

type Chosen = Pick<State, Group | 'colourBy'>;

/** Which colour the points of a name have. Call `follow` after every change of the state. */
export function openColours() {
  const none = () => new Map<string, string>();
  const given = { themes: none(), kinds: none(), languages: none() };
  let chosen: Chosen = { ...nothing, colourBy: 'themes' };

  /** `values` are those that the name has in the group that colours. */
  const of = (values: string[]) => {
    const all = chosen[chosen.colourBy];
    const first = all.length <= palette.length ? all.find((value) => values.includes(value)) : undefined;
    return first === undefined ? grey : given[chosen.colourBy].get(first)!;
  };

  return {
    of,
    /** For the button and the word of a chosen value of the group that colours; nothing for any other. */
    paint(group: Group, value: string) {
      if (group !== chosen.colourBy || !chosen[group].includes(value)) return undefined;
      const colour = of([value]);
      return { '--value': colour, '--on-value': inkOn.includes(colour) ? 'var(--ink)' : '#fff' };
    },
    follow(next: Chosen) {
      chosen = next;
      for (const group of groups) {
        const colours = given[group];
        for (const value of colours.keys()) if (!next[group].includes(value)) colours.delete(value);
        // With more values than colours nothing is given or taken, so that each colour is still there afterwards.
        if (next[group].length > palette.length) continue;
        for (const value of next[group]) {
          const taken = [...colours.values()];
          if (!colours.has(value)) colours.set(value, palette.find((colour) => !taken.includes(colour))!);
        }
      }
    },
  };
}

export type Paint = ReturnType<typeof openColours>['paint'];
