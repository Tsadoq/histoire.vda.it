import { useLayoutEffect, useState } from 'preact/hooks';
import { dayOf, readDay } from './sun';
import type { Place } from './types';

export interface State {
  place: Place;
  moment: number;
  /** The bearing where the visitor looks. Without one the view follows the sun. */
  facing?: number;
  /** "Today" is on: the page shows the present. */
  live: boolean;
  playing: boolean;
  /** The open note: the number of its peak in `hourPeaks`, and whether the play waits for it, with a bar. */
  note?: { peak: number; pauses: boolean };
}

export type HoursState = ReturnType<typeof openState>;

/** What the parts of the hours page share. */
export function openState(first: State) {
  const listeners = new Set<(state: State) => void>();
  let state = first;

  return {
    get: () => state,
    /**
     * A moment closes the note and ends "today" and the play. A place closes the note, ends the play and turns back to
     * the sun. What the same change gives stays.
     */
    set(change: Partial<State>) {
      state = {
        ...state,
        ...('moment' in change && { note: undefined, live: false, playing: false }),
        ...('place' in change && { note: undefined, playing: false, facing: undefined }),
        ...change,
      };
      listeners.forEach((listener) => listener(state));
    },
    /** Returns a function that ends it. */
    subscribe(listener: (state: State) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Gives a component the state, and draws it again after each change. */
export function useNow(state: HoursState): State;
export function useNow(state?: HoursState): State | undefined;
export function useNow(state?: HoursState) {
  const [, draw] = useState(state?.get());
  useLayoutEffect(() => {
    // It may have changed since the component was drawn.
    draw(state?.get());
    return state?.subscribe(draw);
  }, [state]);
  return state?.get();
}

/** Puts the sun over an hour peak on the chosen day and opens its note, without a bar. */
export function goToPeak(state: HoursState, peak: number) {
  const { place, moment } = state.get();
  const passage = readDay(dayOf(moment), place).passages[peak]!;
  state.set({ moment: passage.moment, facing: undefined, note: { peak, pauses: false } });
}
