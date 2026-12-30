import type { HoursState } from './state';
import type { PartProps, Place } from './types';

interface Props extends Omit<PartProps, 'state'> {
  /** Missing until the first place is there. */
  state?: HoursState;
  /** Without a state: gives the page the first place, when the visitor had to try again or chose another one. */
  open: (place: Place) => void;
}

/** The choice of the place, and the message when one does not load. */
export default function Places(_props: Props) {
  return <div class="places" />;
}
