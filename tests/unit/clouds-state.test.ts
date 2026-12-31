import { afterEach, expect, test, vi } from 'vitest';
import { openState } from '../../src/clouds/state';

const page = 'https://histoire.vda.it/it/mer-de-nuages/';

/** Opens the state at an address that ends with `hash`. */
function openAt(hash: string, motion: 'reduce' | 'no-preference' = 'no-preference') {
  const address = new URL(page + hash);
  const write = vi.fn((_state: unknown, _title: string, url: string | URL) => {
    address.href = new URL(url, address).href;
  });
  vi.stubGlobal('location', address);
  vi.stubGlobal('history', { state: null, replaceState: write });
  const events = new EventTarget();
  vi.stubGlobal('addEventListener', events.addEventListener.bind(events));
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === `(prefers-reduced-motion: ${motion})` }));
  return { state: openState(), address, write, events };
}

afterEach(() => vi.unstubAllGlobals());

test.each([
  ['a step', '#2700', 2700],
  ['a number just above a step', '#2704', 2700],
  ['a number just below a step', '#2706', 2710],
  ['a number that is too high', '#9000', 4800],
  ['a number that is too low', '#0', 300],
  ['a word', '#nuages', 1500],
  ['a number with a word', '#2700m', 1500],
  ['an empty address', '', 1500],
  ['an address that ends with its sign', '#', 1500],
])('%s in the address opens at the right cloud top', (_, hash, top) => {
  expect(openAt(hash).state.get().top).toBe(top);
});

test('only keeping the cloud top writes the address, once, and that address opens at the same height', () => {
  const { state, address, write } = openAt('#1800');
  for (let top = 1810; top <= 3200; top += 10) state.set({ top });
  state.set({ place: 'vda-00014', isMoving: false });
  expect(write).not.toHaveBeenCalled();

  state.keep();
  expect(write).toHaveBeenCalledOnce();
  expect(address.href).toBe(`${page}#3200`);
  expect(openAt(address.hash).state.get().top).toBe(3200);
});

test('a browser that refuses to write the address stops nothing, and the next time writes it', () => {
  const { state, address, write } = openAt('#1800');
  state.set({ top: 2000 });
  write.mockImplementationOnce(() => {
    throw new Error('too many calls');
  });
  state.keep();
  expect(address.hash).toBe('#1800');
  state.keep();
  expect(address.hash).toBe('#2000');
});

test('another address in the same tab changes the cloud top and nothing else', () => {
  const { state, address, events } = openAt('#1800');
  state.set({ place: 'vda-00014' });
  const heard = vi.fn();
  state.subscribe(heard);
  address.hash = '#2700';
  events.dispatchEvent(new Event('hashchange'));
  expect(state.get()).toEqual({ top: 2700, isMoving: true, place: 'vda-00014' });
  expect(heard).toHaveBeenCalledOnce();
});

test('the clouds move at the start, but not with reduced motion', () => {
  expect(openAt('').state.get().isMoving).toBe(true);
  expect(openAt('', 'reduce').state.get().isMoving).toBe(false);
});

test('each listener hears each change once, when it is made, until it leaves', () => {
  const { state } = openAt('');
  const heard = vi.fn(() => state.get());
  const other = vi.fn(() => state.get());
  state.subscribe(heard);
  const leave = state.subscribe(other);
  expect(heard).not.toHaveBeenCalled();

  state.set({ top: 2000 });
  state.set({ place: 'vda-00014' });
  leave();
  state.set({ isMoving: false });

  const changes = [
    { top: 2000, isMoving: true },
    { top: 2000, isMoving: true, place: 'vda-00014' },
    { top: 2000, isMoving: false, place: 'vda-00014' },
  ];
  expect(heard.mock.results.map(({ value }) => value)).toEqual(changes);
  expect(other.mock.results.map(({ value }) => value)).toEqual(changes.slice(0, 2));
});
