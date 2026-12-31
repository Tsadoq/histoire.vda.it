import { useLayoutEffect, useState } from 'preact/hooks';

interface Store<State> {
  get: () => State;
  /** Returns a function that ends it. */
  subscribe: (listener: (state: State) => void) => () => void;
}

/** Gives a component the state, and draws it again after each change. */
export function useNow<State>(state: Store<State>): State;
export function useNow<State>(state: Store<State> | undefined): State | undefined;
export function useNow<State>(state: Store<State> | undefined) {
  const [, draw] = useState(state?.get());
  useLayoutEffect(() => {
    // It may have changed since the component was drawn.
    draw(state?.get());
    return state?.subscribe(draw);
  }, [state]);
  return state?.get();
}
