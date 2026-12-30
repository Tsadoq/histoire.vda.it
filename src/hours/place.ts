import { isPhone } from './frame';
import type { State } from './state';
import { bestMoment, dayOf } from './sun';
import { placeIds, type Place, type PlaceId } from './types';

/** The address of each picture, by the path of its file. */
const addresses = import.meta.glob<string>('../pictures/hours/*.webp', {
  query: '?url&no-inline',
  import: 'default',
  eager: true,
});

/** In milliseconds, after which an answer counts as lost. */
const timeLimit = 20_000;

const loading = new Map<PlaceId, Promise<Place>>();
const pictures = new Map<PlaceId, HTMLImageElement>();

/** The place in the part of the address after `#`, such as `#lieu=saint-pierre`; Aosta when it is unknown. */
export function placeInAddress(): PlaceId {
  const asked = new URLSearchParams(location.hash.slice(1)).get('lieu');
  return placeIds.find((id) => id === asked) ?? 'aosta';
}

/** Asks once. After the time limit the request ends, so that the next call asks anew. */
async function ask(address: string) {
  const answer = await fetch(address, { signal: AbortSignal.timeout(timeLimit) });
  if (!answer.ok) throw new Error(`${address} answers ${answer.status}.`);
  return answer;
}

async function loadData(id: PlaceId): Promise<Place> {
  return (await ask(`/data/hours/${id}.json`)).json();
}

async function loadPicture(id: PlaceId) {
  // Not by `src` alone: an `Image` that never loads keeps its request, and the next one would only wait for it.
  const file = await (await ask(addresses[`../pictures/hours/${id}.webp`]!)).blob();
  const picture = new Image();
  await new Promise((resolve, reject) => {
    picture.onload = resolve;
    picture.onerror = () => reject(new Error(`The picture of ${id} did not load.`));
    picture.src = URL.createObjectURL(file);
  });
  // A browser that does not decode it ahead does so when it draws.
  await picture.decode().catch(() => {});
  pictures.set(id, picture);
}

/** Loads the data and the picture of a place, once. After a failure, the next call tries again. */
export function loadPlace(id: PlaceId): Promise<Place> {
  let place = loading.get(id);
  if (!place) {
    place = Promise.all([loadData(id), loadPicture(id)]).then(([data]) => data);
    loading.set(id, place);
    place.catch(() => loading.delete(id));
  }
  return place;
}

/** The picture of a place that has loaded. */
export function pictureOf(id: PlaceId): HTMLImageElement {
  const picture = pictures.get(id);
  if (!picture) throw new Error(`The picture of ${id} has not loaded.`);
  return picture;
}

/** What the page shows first at a place: this year's best moment for its last hour peak. */
export function opening(place: Place): Pick<State, 'place' | 'moment' | 'note'> {
  const year = Number(dayOf(Date.now()).slice(0, 4));
  const peak = place.hourPeaks.length - 1;
  const moment = bestMoment(place.hourPeaks[peak]!, place, year);
  // On a phone, as the page is laid out there, the note would hide the mountains.
  // On a small tablet with the bars of its browser it has room neither beside the name of the peak nor over it.
  if (isPhone() || matchMedia('(max-width: 61em) and (max-height: 61em)').matches) return { place, moment };
  return { place, moment, note: { peak, pauses: false } };
}
