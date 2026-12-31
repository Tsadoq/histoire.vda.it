import type { Language } from '../languages';
import type { Texts } from '../texts';
import type { Columns } from './places';

export { useNow } from '../useNow';

/** The cloud tops that can be set, in metres. */
export const tops = { lowest: 300, highest: 4800, step: 10, opening: 1500 };

export interface State {
  /** The cloud top that the visitor has set, in metres. */
  top: number;
  isMoving: boolean;
  /** The id of the place whose note is open. */
  place?: string;
}

export type CloudsState = ReturnType<typeof openState>;
export type CloudsTexts = Texts['clouds'];

/** What each part of the page gets. */
export interface PartProps {
  state: CloudsState;
  /** Missing until the places have loaded. */
  columns?: Columns;
  texts: CloudsTexts;
  language: Language;
}

/** Reads the part of an address from `#` on: the nearest cloud top that can be set. */
function fromAddress(hash: string) {
  const { lowest, highest, step, opening } = tops;
  const metres = hash.length > 1 ? Number(hash.slice(1)) : NaN;
  if (!Number.isFinite(metres)) return opening;
  return Math.min(highest, Math.max(lowest, Math.round(metres / step) * step));
}

/** What the parts of the page share. Only `keep` writes the cloud top into the address. */
export function openState() {
  const listeners = new Set<(state: State) => void>();
  let state: State = {
    top: fromAddress(location.hash),
    isMoving: !matchMedia('(prefers-reduced-motion: reduce)').matches,
  };

  const set = (change: Partial<State>) => {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener(state));
  };
  // A link to this page that is opened in the same tab does not load the page again.
  addEventListener('hashchange', () => set({ top: fromAddress(location.hash) }));

  return {
    get: () => state,
    set,
    /** For when the visitor lets go of the slider. */
    keep() {
      // WebKit throws after 100 calls in 10 seconds. The next call then writes the address.
      try {
        history.replaceState(history.state, '', `#${state.top}`);
      } catch {}
    },
    /** Returns a function that ends it. */
    subscribe(listener: (state: State) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
