import { useEffect, useRef } from 'preact/hooks';
import { goToPeak, useNow, type HoursState } from './state';
import { sunAt } from './sun';
import type { PartProps } from './types';
import './Today.css';

const minuteOf = (moment: number) => Math.floor(moment / 60_000);

/** Moves the moment on with the clock while "today" is on. Returns a function that ends it. */
export function follow(state: HoursState) {
  // Once a second, so that the minute turns on time, also after the browser has held timers back.
  const timer = setInterval(() => {
    // Asked of the state, which is ahead of what is drawn: a moment that the visitor has just chosen stays.
    const { live, moment } = state.get();
    const now = Date.now();
    if (live && minuteOf(now) !== minuteOf(moment)) state.set({ moment: now, live: true });
  }, 1000);
  return () => clearInterval(timer);
}

/** The button that shows the sky of the present, and keeps showing it while it is on. */
export function TodayButton({ state, texts }: PartProps) {
  const { live } = useNow(state);

  useEffect(() => follow(state), [state]);

  const show = () => state.set({ moment: Date.now(), live: true, facing: undefined });
  return (
    <button type="button" aria-pressed={live} onClick={show}>
      {texts.today.button}
    </button>
  );
}

/** At night, the button that leads to the sun over the hour peak on which the page opens. */
export function WayOut({ state, texts }: PartProps) {
  const { moment, place } = useNow(state);
  const last = place.hourPeaks.length - 1;
  const box = useRef<HTMLDivElement>(null);
  const go = () => {
    // The button goes with the night. The focus stays where it was, on its box.
    box.current!.focus();
    goToPeak(state, last);
  };

  return (
    <div ref={box} class="way-out" tabIndex={-1}>
      {sunAt(moment, place).angle < 0 && (
        <button type="button" onClick={go}>
          {texts.today.wayOut.replace('{peak}', texts.peaksInSentence[place.hourPeaks[last]!.id]!)}
        </button>
      )}
    </div>
  );
}
