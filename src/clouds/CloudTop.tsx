import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { counted, written } from '../number';
import { numbersAt } from './places';
import { tops, useNow, type PartProps } from './state';
import '../styles/slider.css';
import './CloudTop.css';

/** The slider of the cloud top, the sentence on what is above the clouds, and the button that pauses them. */
export default function CloudTop({ state, columns, texts, language }: PartProps) {
  const { top, isMoving } = useNow(state);
  const words = texts.cloudTop;
  const slider = useRef<HTMLInputElement>(null);
  const isHeld = useRef(false);
  const isChanged = useRef(false);
  /** The cloud top at which the visitor last stopped. */
  const [stopped, setStopped] = useState<number>();

  const release = useCallback(() => {
    // WebKit takes the focus away after the press, and gives no click when the button is let go off the slider.
    if (isHeld.current && slider.current!.dataset.pressed !== undefined) slider.current!.focus();
    isHeld.current = false;
    if (!isChanged.current) return;
    isChanged.current = false;
    state.keep();
    setStopped(state.get().top);
  }, [state]);

  // On the window: the slider may not have the focus when the mouse or the key is let go, and WebKit takes it away in
  // the middle of a press. `blur` is for a window that is left while a key is held.
  useEffect(() => {
    const ends = ['pointerup', 'pointercancel', 'keyup', 'blur'];
    ends.forEach((end) => addEventListener(end, release));
    return () => ends.forEach((end) => removeEventListener(end, release));
  }, [release]);

  // `focus()` below draws the focus ring around the slider after a press too. This hides it until the next key.
  useEffect(() => {
    const byKey = () => delete slider.current!.dataset.pressed;
    addEventListener('keydown', byKey);
    return () => removeEventListener('keydown', byKey);
  }, []);

  const hold = () => {
    isHeld.current = true;
  };

  const metres = (value: number) => words.height.replace('{height}', written(language, value));

  const sentence = (value: number) => {
    if (!columns) return '';
    const { land, peaks, towns } = numbersAt(value, columns);
    const some = (forms: typeof words.peaks, count: number) => (count ? counted(language, forms, count) : forms.none);
    return words.sentence
      // High up the share rounds to 0 while peaks still stand above the clouds.
      .replace('{land}', land === 0 && peaks + towns > 0 ? '<1' : written(language, land))
      .replace('{peaks}', some(words.peaks, peaks))
      .replace('{towns}', some(words.towns, towns));
  };

  return (
    <div class="cloud-top slider">
      <span class="cloud-top-caption" aria-hidden="true">
        {words.label}
      </span>
      <div class="cloud-top-head">
        <b>{metres(top)}</b>
        <button type="button" onClick={() => state.set({ isMoving: !isMoving })}>
          {isMoving ? words.pause : words.move}
        </button>
      </div>
      <input
        ref={slider}
        type="range"
        aria-label={words.label}
        aria-valuetext={metres(top)}
        min={tops.lowest}
        max={tops.highest}
        step={tops.step}
        value={top}
        onPointerDown={({ currentTarget }) => {
          currentTarget.dataset.pressed = '';
          hold();
        }}
        onKeyDown={hold}
        // WebKit does not focus a slider on a press, and a name that the clouds cover must not keep the focus.
        onClick={({ currentTarget }) => currentTarget.focus()}
        onInput={({ currentTarget }) => {
          currentTarget.focus();
          isChanged.current = true;
          setStopped(undefined);
          state.set({ top: Number(currentTarget.value) });
        }}
        // A screen reader can move the slider without a press that ends.
        onChange={() => {
          if (!isHeld.current) release();
        }}
      />
      {/* A screen reader reads one of the two: the lower one, only for the top at which the visitor let go. */}
      <p class="cloud-top-sentence" aria-hidden={stopped === top || undefined}>
        {sentence(top)}
      </p>
      <div class="only-spoken" role="status">
        {stopped === top && sentence(top)}
      </div>
    </div>
  );
}
