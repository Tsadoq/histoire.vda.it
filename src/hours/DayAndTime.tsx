import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { goToPeak, useNow, type HoursState } from './state';
import { clockText, dayOf, inSentence, isExact, isInLine, isLit, momentOf, readDay, sunAt, sunText } from './sun';
import type { PartProps } from './types';
import '../styles/slider.css';
import './DayAndTime.css';

const minuteLength = 60_000;
/** The days of the three buttons, as month and day. */
const seasons = [
  ['december', '12-21'],
  ['equinox', '03-20'],
  ['june', '06-21'],
] as const;

const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, hole: string) => values[hole]!);

/** Clock time and sun time, and whether the sun reaches the place. */
export function Times({ state, texts, language }: PartProps) {
  const { place, moment, playing, note } = useNow(state);
  const sun = sunAt(moment, place);
  const { angle, sunTime } = sun;
  const lit = isLit(sun, place);
  const atPeak = place.hourPeaks.find((peak) => isInLine(sun, peak));
  const { light } = readDay(dayOf(moment), place);

  const words = texts.times;
  let sentence;
  if (atPeak) sentence = fill(lit ? words.abovePeak : words.behindPeak, { peak: texts.peaksInSentence[atPeak.id]! });
  else if (angle < -6) sentence = words.night;
  else if (angle < 0) sentence = sunTime < 12 ? words.beforeSunrise : words.afterSunset;
  else sentence = lit ? words.onPlace : words.behindMountain;
  if (atPeak && lit && isExact(sunTime, atPeak.hour))
    sentence += ` ${fill(words.asNamed, { itIs: texts.hourWords[atPeak.hour]!.itIs })}`;
  const sunlight = light.length
    ? fill(light.length > 1 ? words.lightWithGaps : words.light, {
        from: inSentence(language, clockText(light[0]![0])),
        to: inSentence(language, clockText(light.at(-1)![1])),
      })
    : words.noLight;

  return (
    <div class="times">
      <div class="clocks">
        <p>
          <b>{clockText(moment)}</b>{' '}
          {words.clock}
        </p>
        <p>
          <b>{sunText(sunTime)}</b>{' '}
          {words.sun}
        </p>
      </div>
      {/* While the day plays the line changes too often to be read out. */}
      <p class={note ? 'says under-note' : 'says'} aria-live={playing ? 'off' : 'polite'}>
        {sentence} <span class={atPeak && 'beside-peak'}>{sunlight}</span>
      </p>
    </div>
  );
}

/** For each hour peak a button with the hour in its name and the sun time of the chosen day. */
export function HourPeaks({ state, texts, language }: PartProps) {
  const { place, moment } = useNow(state);
  const sun = sunAt(moment, place);
  const { passages } = readDay(dayOf(moment), place);
  const words = texts.hourPeaks;

  return (
    <div class="hour-peaks" role="group" aria-label={words.label}>
      {place.hourPeaks.map((peak, number) => {
        const { above, sunTime } = passages[number]!;
        return (
          <button
            key={peak.id}
            type="button"
            class={isInLine(sun, peak) ? 'at-sun' : undefined}
            onClick={() => goToPeak(state, number)}
          >
            <b>{peak.name}</b>
            {fill(words.name, { hour: texts.hourWords[peak.hour]!.name })}{' '}
            {fill(above ? words.sun : words.sunBehind, { time: inSentence(language, sunText(sunTime)) })}
          </button>
        );
      })}
    </div>
  );
}

/** Shows another day at the same clock time, or at midday when it is night then. */
function choose(state: HoursState, day: string, clock = clockText(state.get().moment)) {
  const { place } = state.get();
  const [hours, minutes] = clock.split(':');
  const kept = momentOf(day, Number(hours) * 60 + Number(minutes));
  state.set({ moment: sunAt(kept, place).angle < 0 ? momentOf(day, 12 * 60) : kept, facing: undefined });
}

/** Whether the date field holds a day: while a year is typed, it holds years such as 0002. */
function isDay(value: string) {
  const year = Number(value.split('-')[0]);
  return year >= 1900 && year <= 2100;
}

interface DaysProps extends PartProps {
  /** The button "today", which stands after those of the three days. */
  children?: ComponentChildren;
}

/** The buttons of the days, and the field for any other day. */
export function Days({ state, texts, children }: DaysProps) {
  const day = dayOf(useNow(state).moment);
  const field = useRef<HTMLInputElement>(null);
  const showDay = () => {
    field.current!.value = day;
  };
  // Only when the day changes: a new drawing must not undo what somebody is typing.
  useLayoutEffect(showDay, [day]);
  // The clock time from before the visitor began to type, and the moment that the typing last led to. A day typed
  // part by part can pass over a day whose clock jumps to midday.
  const visit = useRef<{ clock: string; moment: number } | undefined>(undefined);
  const { label, other } = texts.days;

  return (
    <>
      <div class="days" role="group" aria-label={label}>
        {seasons.map(([season, date]) => (
          <button
            key={season}
            type="button"
            aria-pressed={day.slice(5) === date}
            onClick={() => choose(state, `${dayOf(Date.now()).slice(0, 4)}-${date}`)}
          >
            {texts.days[season]}
          </button>
        ))}
        {children}
      </div>
      <label class="other-day">
        <span>{other}</span>
        <input
          ref={field}
          type="date"
          aria-label={other}
          min="1900-01-01"
          max="2100-12-31"
          onFocus={() => {
            visit.current = undefined;
          }}
          onChange={({ currentTarget: { value } }) => {
            if (!isDay(value)) return;
            const { moment } = state.get();
            // Another moment than the last one of the typing was chosen elsewhere.
            if (visit.current?.moment !== moment) visit.current = { clock: clockText(moment), moment };
            choose(state, value, visit.current.clock);
            visit.current.moment = state.get().moment;
          }}
          // Not when it holds a day: in WebKit `blur` comes before `change`, and the typed day would be lost.
          onBlur={({ currentTarget: { value } }) => {
            if (!isDay(value)) showDay();
          }}
        />
      </label>
    </>
  );
}

/** A track that marks the moments of a day when the sun reaches the place. */
function track(start: number, minutes: number, light: [number, number][]) {
  // Where the middle of the thumb, 28px wide, stands at that moment.
  const at = (moment: number) => `calc(14px + (100% - 28px) * ${((moment - start) / minuteLength / (minutes - 1)).toFixed(4)})`;
  const bands = light.flatMap(([from, to]) => [`var(--shade) 0 ${at(from)}`, `var(--sunlit) 0 ${at(to)}`]);
  // Two positions, so that a day without sun also has the two stops that older browsers ask for.
  return `linear-gradient(90deg, ${[...bands, 'var(--shade) 0 100%'].join()})`;
}

/** The time of the day. */
export function Slider({ state, texts, language }: PartProps) {
  const { place, moment } = useNow(state);
  const { start, minutes, light } = readDay(dayOf(moment), place);
  const spoken = {
    clock: inSentence(language, clockText(moment)),
    sun: inSentence(language, sunText(sunAt(moment, place).sunTime)),
  };

  return (
    <div class="slider">
      <input
        type="range"
        aria-label={texts.slider.label}
        aria-valuetext={fill(texts.slider.value, spoken)}
        min={0}
        max={minutes - 1}
        step={1}
        value={Math.floor((moment - start) / minuteLength)}
        style={{ '--track': track(start, minutes, light) }}
        onInput={({ currentTarget }) => state.set({ moment: start + Number(currentTarget.value) * minuteLength })}
      />
    </div>
  );
}
