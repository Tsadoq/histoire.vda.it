import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import CloseButton from '../names/CloseButton';
import { useCloseOnEscape, useCloseOutside } from '../names/closing';
import type { PartProps } from './state';
import './Explanation.css';

/** The button that opens the text on how a sea of clouds forms, and that text. */
export default function Explanation({ texts }: PartProps) {
  const [isOpen, setOpen] = useState(false);
  /** The panel and the note. A press there leaves the text open: closing it would move them from under the finger. */
  const column = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  /** For the cross, and for Escape from the text. */
  const close = () => {
    setOpen(false);
    button.current!.focus({ preventScroll: true });
  };
  // With the focus elsewhere, Escape leaves it where the visitor has put it.
  useCloseOnEscape(isOpen, () => {
    if (button.current!.parentElement!.contains(document.activeElement)) close();
    else setOpen(false);
  });
  useLayoutEffect(() => {
    column.current = button.current!.closest<HTMLElement>('.clouds-side');
  }, []);
  useCloseOutside(isOpen, column, () => setOpen(false));
  useLayoutEffect(() => {
    // On a low screen the text pushes the button out of the panel, which then scrolls.
    if (isOpen) button.current!.scrollIntoView({ block: 'nearest' });
  }, [isOpen]);

  return (
    <div class="explanation">
      <button ref={button} class="explanation-open" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
        {texts.explanation.button}
      </button>
      {isOpen && (
        <div class="explanation-box">
          {/* Takes the focus, so that the keys can scroll it. */}
          <p tabIndex={0}>{texts.explanation.text}</p>
          <CloseButton label={texts.explanation.close} onClick={close} />
        </div>
      )}
    </div>
  );
}
