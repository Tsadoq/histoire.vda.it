import Icon from '../names/Icon';
import { zoomStep } from './input';
import './MapButtons.css';

interface Props {
  texts: { closer: string; farther: string; wholeValley: string };
  /** Comes so many times as close. */
  zoom: (closer: number) => void;
  showWholeValley: () => void;
}

/** The buttons of a map. Each page says where they lie. */
export default function MapButtons({ texts, zoom, showWholeValley }: Props) {
  return (
    <div class="map-buttons glass">
      <button aria-label={texts.closer} onClick={() => zoom(zoomStep)}>
        <Icon path="M10 3v14M3 10h14" />
      </button>
      <button aria-label={texts.farther} onClick={() => zoom(1 / zoomStep)}>
        <Icon path="M3 10h14" />
      </button>
      <button aria-label={texts.wholeValley} onClick={showWholeValley}>
        <Icon path="M2 7V2h5M13 2h5v5M18 13v5h-5M7 18H2v-5" />
      </button>
    </div>
  );
}
