import { useEffect, useRef, useState } from 'preact/hooks';
import { loadPlace, opening, placeInAddress } from './place';
import { useNow, type HoursState } from './state';
import { placeIds, type PartProps, type Place, type PlaceId } from './types';
import './Places.css';

interface Props extends Omit<PartProps, 'state'> {
  /** Missing until the first place is there. */
  state?: HoursState;
  /** Without a state: gives the page its first place. */
  open: (place: Place) => void;
}

/** A place that is wanted and not yet on the screen: it loads or has failed. */
interface Wanted {
  id: PlaceId;
  hasFailed?: boolean;
}

/** The address names the place on the screen. It is replaced, so that no step is added to the history. */
function putInAddress(id: PlaceId) {
  if (placeInAddress() !== id) history.replaceState(history.state, '', `#lieu=${id}`);
}

/** The choice of the place, and the message when one does not load. */
export default function Places({ state, texts, open }: Props) {
  const now = useNow(state);
  const [wanted, setWanted] = useState<Wanted>();
  const box = useRef<HTMLDivElement>(null);
  const choice = useRef<HTMLSelectElement>(null);
  // One value for each attempt, because two tries of a place have the same id. What it has replaced changes nothing.
  const attempt = useRef<object>(undefined);

  function load(id: PlaceId) {
    const mine = {};
    attempt.current = mine;
    setWanted({ id });
    loadPlace(id).then(
      (place) => {
        if (attempt.current !== mine) return;
        // The place on the screen, asked for again, stays as the visitor left it.
        if (!state) open(place);
        else if (state.get().place !== place) state.set(opening(place));
        putInAddress(id);
        setWanted(undefined);
      },
      () => {
        if (attempt.current === mine) setWanted({ id, hasFailed: true });
      },
    );
  }

  useEffect(() => {
    if (state) return;
    // The server's page has the choice before this program runs: what the visitor chose by then holds.
    const early = choice.current!.value as PlaceId;
    load(early === 'aosta' ? placeInAddress() : early);
  }, []);

  useEffect(() => {
    // Also when the visitor changes the part of the address after `#` by hand.
    const follow = () => load(placeInAddress());
    addEventListener('popstate', follow);
    return () => removeEventListener('popstate', follow);
  }, [state]);

  return (
    // It takes the focus after "try again": on a phone, the focus on the choice would open its list.
    <div ref={box} class="places" tabIndex={-1} role="group" aria-label={texts.places.label}>
      <label>
        <span>{texts.places.label}</span>
        {/* While another place loads, or after it failed, this shows which one is being tried. */}
        <select
          ref={choice}
          aria-label={texts.places.label}
          value={wanted?.id ?? now?.place.id ?? 'aosta'}
          onChange={({ currentTarget }) => load(currentTarget.value as PlaceId)}
        >
          {placeIds.map((id) => (
            <option key={id} value={id}>
              {texts.places.names[id]}
            </option>
          ))}
        </select>
      </label>
      <div class="failure" aria-live="polite">
        {wanted?.hasFailed && (
          <>
            <p>{texts.places.failed}</p>
            <button
              type="button"
              onClick={() => {
                // The button goes away, and would take the focus with it.
                box.current!.focus();
                load(wanted.id);
              }}
            >
              {texts.places.tryAgain}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
