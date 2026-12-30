import type { ComponentChildren } from 'preact';
import type { PartProps } from './types';

/** Clock time and sun time, and whether the sun reaches the place. */
export function Times(_props: PartProps) {
  return <div class="times" />;
}

/** For each hour peak a button with the hour in its name and the sun time of the chosen day. */
export function HourPeaks(_props: PartProps) {
  return <div class="hour-peaks" />;
}

interface DaysProps extends PartProps {
  /** The button "today", which stands after those of the three days. */
  children?: ComponentChildren;
}

/** The buttons of the days, and the field for any other day. */
export function Days({ children }: DaysProps) {
  return (
    <>
      <div class="days">{children}</div>
      <div class="other-day" />
    </>
  );
}

/** The time of the day. */
export function Slider(_props: PartProps) {
  return <div class="slider" />;
}
