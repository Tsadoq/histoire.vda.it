import type { RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';

/** While something is open, closes it on Escape, unless something else has used the key. */
export function useCloseOnEscape(isOpen: boolean, close: () => void) {
  const closer = useRef(close);
  closer.current = close;
  // Not `useEffect`, which can come after the next key.
  useLayoutEffect(() => {
    if (!isOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
      // One thing for each press: the listeners after this one leave the event alone.
      event.preventDefault();
      closer.current();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [isOpen]);
}

/** While something is open, closes it on a press outside its area, or when the focus goes there. */
export function useCloseOutside(isOpen: boolean, area: RefObject<HTMLElement | null>, close: () => void) {
  useLayoutEffect(() => {
    if (!isOpen) return;
    const closeOutside = ({ target }: Event) => {
      if (!area.current!.contains(target as Node)) close();
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
    };
  }, [isOpen]);
}
