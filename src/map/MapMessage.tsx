import type { MapState } from './start';
import './MapMessage.css';

interface Props {
  map?: MapState;
  /** Whether what the page shows on the map did not arrive. */
  isEmpty: boolean;
  texts: { failed: string; map: { failed: string; notAvailable: string } };
}

/** Says what is missing on the page, if anything. Each page says where it lies. */
export default function MapMessage({ map, isEmpty, texts }: Props) {
  // `notAvailable` sends the visitor to the rest of the page, so it says nothing when that is empty too.
  const problem = map === 'failed' ? texts.map.failed : isEmpty ? texts.failed : map === 'notAvailable' && texts.map.notAvailable;
  if (!problem) return null;
  return (
    <p class="map-message glass" role="alert">
      {problem}
    </p>
  );
}
