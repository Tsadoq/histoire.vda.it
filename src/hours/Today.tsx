import type { PartProps } from './types';

/** The button that shows the sky of the present. */
export function TodayButton(_props: PartProps) {
  return <div class="today" />;
}

/** At night, the button that leads to the sun over the hour peak. */
export function WayOut(_props: PartProps) {
  return <div class="way-out" />;
}
