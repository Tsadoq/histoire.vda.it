import { h, render } from 'preact';
import { useLayoutEffect } from 'preact/hooks';
import { expect, test, vi } from 'vitest';
import { goToPeak, openState, useNow, type HoursState } from '../../src/hours/state';
import { dayOf, sunAt } from '../../src/hours/sun';
import type { Place } from '../../src/hours/types';

const aosta: Place = {
  id: 'aosta',
  latitude: 45.737,
  longitude: 7.315,
  hourPeaks: [
    { id: 'mont-emilius', name: 'Mont Emilius', height: 3558, bearing: 142, angle: 20, hour: 10 },
    { id: 'becca-di-nona', name: 'Becca di Nona', height: 3138, bearing: 148, angle: 21, hour: 11 },
  ],
  others: [],
  horizon: Array(2901).fill(0),
  top: 30,
};
const chatillon: Place = { ...aosta, id: 'chatillon', latitude: 45.749, longitude: 7.616 };
const noon = Date.UTC(2026, 5, 21, 11);

/** The visitor has looked to the side while the play stood at a peak. */
const first = {
  place: aosta,
  moment: noon,
  facing: 120,
  live: false,
  playing: true,
  note: { peak: 0, pauses: true },
};

test('a new moment closes the note, ends "live" and the play, and leaves the place and the view', () => {
  const state = openState({ ...first, live: true });
  state.set({ moment: noon + 60_000 });
  expect(state.get()).toEqual({ place: aosta, moment: noon + 60_000, facing: 120, live: false, playing: false });
});

test('what comes with a new moment holds', () => {
  const state = openState(first);
  const given = { moment: noon + 60_000, live: true, playing: true, note: { peak: 0, pauses: false } };
  state.set(given);
  expect(state.get()).toEqual({ place: aosta, facing: 120, ...given });
});

test('a new place closes the note, ends the play and turns back to the sun', () => {
  const state = openState(first);
  state.set({ place: chatillon });
  expect(state.get()).toEqual({ place: chatillon, moment: noon, live: false, playing: false });
});

test('a moment or a place counts as new when it is the same as before', () => {
  const state = openState({ ...first, live: true });
  state.set({ moment: noon });
  expect(state.get()).toEqual({ place: aosta, moment: noon, facing: 120, live: false, playing: false });

  const other = openState(first);
  other.set({ place: aosta });
  expect(other.get()).toEqual({ place: aosta, moment: noon, live: false, playing: false });
});

test('looking around changes nothing else', () => {
  const state = openState({ ...first, live: true });
  state.set({ facing: 200 });
  expect(state.get()).toEqual({ ...first, live: true, facing: 200 });
});

test('each listener hears each change once, when it is made, until it leaves', () => {
  const state = openState(first);
  const heard = vi.fn(() => state.get().moment);
  const other = vi.fn(() => state.get().moment);
  state.subscribe(heard);
  const leave = state.subscribe(other);
  expect(heard).not.toHaveBeenCalled();

  state.set({ moment: noon + 1 });
  state.set({ moment: noon + 2 });
  leave();
  state.set({ moment: noon + 3 });

  expect(heard.mock.results.map(({ value }) => value)).toEqual([noon + 1, noon + 2, noon + 3]);
  expect(other.mock.results.map(({ value }) => value)).toEqual([noon + 1, noon + 2]);
});

test.each([
  ['just after midnight', '2026-06-21T00:30+02:00'],
  ['just before midnight', '2026-06-21T23:30+02:00'],
])('from %s, going to a peak puts the sun over it on the same day and opens its note without a bar', (_, from) => {
  const state = openState({ ...first, moment: Date.parse(from), live: true });
  goToPeak(state, 1);
  const { moment, ...rest } = state.get();
  expect(dayOf(moment)).toBe('2026-06-21');
  expect(sunAt(moment, aosta).bearing).toBeCloseTo(148, 1);
  expect(rest).toEqual({ place: aosta, live: false, playing: false, note: { peak: 1, pauses: false } });
});

test('a component always draws the present state, before there is one and when it gets another', async () => {
  // The component puts nothing on the page, so Preact needs no more of a browser than this.
  vi.stubGlobal('document', {});
  const page = { childNodes: [] } as unknown as Element;
  let drawn: number | undefined;
  let onScreen: (() => void) | undefined;
  function Part({ state }: { state?: HoursState }) {
    useLayoutEffect(() => onScreen?.(), [state]);
    drawn = useNow(state)?.moment;
    return null;
  }
  render(h(Part, { state: undefined }), page);
  expect(drawn).toBeUndefined();

  const state = openState(first);
  // A change after the first drawing, before the component listens.
  onScreen = () => state.set({ moment: noon + 1 });
  render(h(Part, { state }), page);
  onScreen = undefined;
  await vi.waitFor(() => expect(drawn).toBe(noon + 1));
  state.set({ moment: noon + 2 });
  await vi.waitFor(() => expect(drawn).toBe(noon + 2));

  const other = openState({ ...first, moment: noon + 3 });
  render(h(Part, { state: other }), page);
  expect(drawn).toBe(noon + 3);
  other.set({ moment: noon + 4 });
  await vi.waitFor(() => expect(drawn).toBe(noon + 4));
  vi.unstubAllGlobals();
});
