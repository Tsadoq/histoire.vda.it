import { smallScreen, startTop } from '../map/view';
import lowAvif from '../pictures/clouds-map-low.avif';
import lowWebp from '../pictures/clouds-map-low.webp';
import smallAvif from '../pictures/clouds-map-small.avif';
import smallWebp from '../pictures/clouds-map-small.webp';
import wideAvif from '../pictures/clouds-map-wide.avif';
import wideWebp from '../pictures/clouds-map-wide.webp';
import { lowScreen } from './opening';
import '../pictures/clouds-map.css';
import './Still.css';

/** The first frame of the map without its names, for each of its opening views. */
export default function Still({ isReplaced }: { isReplaced: boolean }) {
  return (
    <picture>
      <source media={lowScreen} type="image/avif" srcset={lowAvif.src} />
      <source media={lowScreen} type="image/webp" srcset={lowWebp.src} />
      <source media={smallScreen} type="image/avif" srcset={smallAvif.src} />
      <source media={smallScreen} type="image/webp" srcset={smallWebp.src} />
      <source type="image/avif" srcset={wideAvif.src} />
      <img
        id="still"
        class={isReplaced ? 'clouds-still replaced' : 'clouds-still'}
        style={{ '--start-top': `${startTop}px` }}
        src={wideWebp.src}
        alt=""
        fetchpriority="high"
      />
    </picture>
  );
}
