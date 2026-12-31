import { useLayoutEffect, useRef } from 'preact/hooks';
import CloseButton from '../names/CloseButton';
import { written } from '../number';
import { useNow, type PartProps } from './state';
import './PlaceNote.css';

/** The note of the open place. Without one it shows nothing. */
export default function PlaceNote({ state, columns, texts, language }: PartProps) {
  const { place } = useNow(state);
  /** The place that the note shows: none until the places have loaded. */
  const id = columns && place;
  const note = useRef<HTMLElement>(null);
  /** What had the focus before the note. */
  const before = useRef<HTMLElement>(null);
  const holdsFocus = () => note.current!.contains(document.activeElement);

  useLayoutEffect(() => {
    // With the focus already here, it still goes back to where it was before.
    if (!id || holdsFocus()) return;
    before.current = document.activeElement as HTMLElement;
    // Otherwise the map and all the names before this one would lie between it and its note.
    if (before.current.closest('.map-labels')) note.current!.focus({ preventScroll: true });
  }, [id]);

  const close = () => {
    // While the note still stands: afterwards nobody can tell whether it had the focus.
    if (holdsFocus()) {
      before.current?.focus({ preventScroll: true });
      // Nothing had it before, or that is gone.
      if (holdsFocus()) document.querySelector<HTMLElement>('canvas.map')?.focus({ preventScroll: true });
    }
    state.set({ place: undefined });
  };
  const isOpen = !!id;
  useLayoutEffect(() => {
    if (!isOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented) close();
    };
    // The window hears of a key last, so the text on the sea of clouds, when it is open, closes first.
    addEventListener('keydown', closeOnEscape);
    return () => removeEventListener('keydown', closeOnEscape);
  }, [isOpen]);

  if (!id) return null;

  const row = columns.id.indexOf(id);
  const name = columns.name[row]!;
  return (
    <section ref={note} class="place-note card glass" aria-label={name} tabIndex={-1}>
      <h2>{name}</h2>
      <p>{texts.note.height.replace('{height}', written(language, columns.height[row]!))}</p>
      <a href={`/${language}/noms-et-origines/#nom=${id}`} target="_blank" rel="noopener">
        {texts.note.card}
      </a>
      <CloseButton label={texts.note.close} onClick={close} />
    </section>
  );
}
