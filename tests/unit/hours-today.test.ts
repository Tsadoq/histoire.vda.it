import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openState } from '../../src/hours/state';
import { clockText, momentOf } from '../../src/hours/sun';
import { follow } from '../../src/hours/Today';
import type { Place } from '../../src/hours/types';

/** 20:00:30 in the Aosta Valley. */
const evening = momentOf('2026-12-21', 20 * 60) + 30_000;

/** The clock is followed, as from the start of the page, and then "today" is turned on. The place plays no part. */
function on() {
  const state = openState({ place: {} as Place, moment: momentOf('2026-06-21', 12 * 60), live: false, playing: false });
  const stop = follow(state);
  state.set({ moment: evening, live: true });
  return { state, stop };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(evening);
});
afterEach(() => vi.useRealTimers());

test('"today" moves on when the minute turns, and catches up after timers were held back', () => {
  const { state } = on();
  const heard = vi.fn();
  state.subscribe(heard);
  vi.advanceTimersByTime(29_000);
  expect(heard).not.toHaveBeenCalled();
  vi.advanceTimersByTime(2_000);
  expect(clockText(state.get().moment)).toBe('20:01');
  expect(state.get().live).toBe(true);
  expect(heard).toHaveBeenCalledOnce();

  vi.setSystemTime(evening + 3_600_000);
  vi.advanceTimersByTime(1_000);
  expect(clockText(state.get().moment)).toBe('21:00');
});

test('a moment that is chosen just before a tick stays', () => {
  const { state } = on();
  vi.advanceTimersByTime(29_900);
  const chosen = momentOf('2026-06-21', 12 * 60);
  state.set({ moment: chosen });
  vi.advanceTimersByTime(60_000);
  expect(state.get()).toMatchObject({ moment: chosen, live: false });
});

test('no timer is left at the end', () => {
  const { stop } = on();
  vi.advanceTimersByTime(90_000);
  stop();
  expect(vi.getTimerCount()).toBe(0);
});
