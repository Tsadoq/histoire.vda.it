// With its ending, so that `pictures/still.ts` can read this file without a build.
import { starts } from '../map/view.ts';

type Starts = typeof starts;

/** A low window, such as a phone on its side, where the panel stands beside the valley. */
export const lowScreen = '(max-width: 1100px) and (max-height: 500px)';

/** The panel covers the lower left corner, so the valley stands a little higher and farther to the right. */
export const wide: Starts['wide'] = {
  view: starts.wide.view,
  picture: { width: 1540, height: 850, lens: { focal: 1680, x: 864, y: 366 } },
};

/** Between the way back and the panel, which covers the lower part of the screen. */
export const small: Starts['small'] = {
  view: { ...starts.small.view, pitch: 1.15 },
  picture: { width: 800, height: 1180, lens: { focal: 3150, x: 396, y: 260 } },
};

/** To the right of the panel in a low window, such as a phone on its side. */
export const low: Starts['small'] = {
  view: small.view,
  picture: { width: 1850, height: 720, lens: { focal: 3150, x: 1450, y: 270 } },
};

/** The views of the whole valley in the space that the panel leaves free. They follow the height of the window. */
export function openingViews(): Starts {
  const isLow = matchMedia(lowScreen);
  return {
    get wide() {
      return isLow.matches ? low : wide;
    },
    get small() {
      return isLow.matches ? low : small;
    },
  };
}
