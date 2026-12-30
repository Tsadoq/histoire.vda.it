import { useEffect, useState } from 'preact/hooks';
import { goToPeak, useNow, type HoursState } from './state';
import { dayOf, readDay } from './sun';
import type { PartProps, Place } from './types';
import './Play.css';

/** How much of the day passes in the time that the play runs: 45 minutes in a second. */
const speed = 45 * 60;
const hour = 3_600_000;
const reducedMotion = '(prefers-reduced-motion: reduce)';

/** The first hour peak that the sun, while it is up, reaches after one moment and by another; -1 when none. */
function peakBetween(place: Place, from: number, to: number) {
  const { passages } = readDay(dayOf(from), place);
  return passages.findIndex((passage) => passage.angle > 0 && passage.moment > from && passage.moment <= to);
}

/** A note that holds the play stays, and loses its bar. */
function stop(state: HoursState) {
  const { playing, note } = state.get();
  if (playing) state.set({ playing: false, note: note && { ...note, pauses: false } });
}

/** Lets the sun go on until it stands over an hour peak, where the note holds the play. */
function step(state: HoursState, elapsed: number) {
  const { playing, place, moment, note } = state.get();
  if (!playing || note?.pauses) return;
  const to = moment + elapsed * speed;
  const peak = peakBetween(place, moment, to);
  if (peak < 0) state.set({ moment: to, playing: true });
  else state.set({ moment: readDay(dayOf(moment), place).passages[peak]!.moment, playing: true, note: { peak, pauses: true } });
}

/** Without motion, one press: an hour further, or to the next hour peak if that comes first. */
function jump(state: HoursState) {
  const { place, moment } = state.get();
  const peak = peakBetween(place, moment, moment + hour);
  if (peak < 0) state.set({ moment: moment + hour });
  else goToPeak(state, peak);
}

/** The button that plays the day. */
export default function Play({ state, texts }: PartProps) {
  const { playing } = useNow(state);
  const [still, setStill] = useState(() => matchMedia(reducedMotion).matches);

  useEffect(() => {
    const query = matchMedia(reducedMotion);
    const change = () => {
      setStill(query.matches);
      stop(state);
    };
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, [state]);

  useEffect(() => {
    if (!playing) return;
    let before: number | undefined;
    let request = requestAnimationFrame(function frame(time) {
      request = requestAnimationFrame(frame);
      // After a halt, as in a hidden tab, the sun does not leap.
      const elapsed = Math.min(100, time - (before ?? time));
      before = time;
      if (elapsed > 0) step(state, elapsed);
    });
    return () => cancelAnimationFrame(request);
  }, [state, playing]);

  const press = () => {
    if (state.get().playing) stop(state);
    else if (still) jump(state);
    else state.set({ playing: true, note: undefined, facing: undefined, live: false });
  };

  const { start, stop: halt, step: further } = texts.play;
  return (
    <button type="button" class="play" onClick={press}>
      {playing ? halt : still ? further : start}
    </button>
  );
}
