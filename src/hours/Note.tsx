import { useLayoutEffect, useRef } from 'preact/hooks';
import { currentFrame, isPhone, letterSize, onFrame, type Frame } from './frame';
import { useNow, type State } from './state';
import { dayOf, inSentence, isExact, readDay, sunText, within } from './sun';
import type { HourPeak, PartProps } from './types';
import './Note.css';

/** How the hour compares on the chosen day. */
function proof({ place, moment }: State, number: number, peak: HourPeak, { texts, language }: Omit<PartProps, 'state'>) {
  const passage = readDay(dayOf(moment), place).passages[number]!;
  const { exact, above, behind } = texts.note;
  if (passage.above && isExact(passage.sunTime, peak.hour)) return exact.replace('{at}', texts.hourWords[peak.hour]!.at);
  return (passage.above ? above : behind).replace('{time}', inSentence(language, sunText(passage.sunTime)));
}

/** Puts the box of the note over the name of its peak, or on a phone over the last rows of the panel. */
function lay(box: HTMLElement, number: number, { names, width, horizon }: Frame) {
  const scene = box.parentElement!;
  if (isPhone()) {
    const panel = scene.querySelector<HTMLElement>('.panel')!;
    const time = panel.querySelector<HTMLElement>('.time')!;
    const bottom = scene.clientHeight - panel.offsetTop - time.offsetTop + 4;
    Object.assign(box.style, { left: '', top: '', right: '', bottom: `${bottom}px`, width: '' });
    return;
  }
  const name = names[number];
  // While the peak is out of sight the note stays where it was.
  if (!name) return;
  box.style.width = '';
  const [w, h] = [box.offsetWidth, box.offsetHeight];
  let x = within(name.x + 26, 20, width - w - 20);
  const above = Math.min(...names.flatMap((other) => (other ? [other.top] : [])));
  let y = above - h - 12;
  // Too high for the screen: beside the names instead. Where little room is left there, under them, or else at the edge.
  if (y < 20) {
    y = 20;
    const rem = letterSize();
    const [beside, under] = [name.x + 26 + 11.25 * rem, name.top + 3.75 * rem];
    const room = width - 20 - beside;
    if (room >= Math.min(w, 16.25 * rem)) {
      x = beside;
      if (room < w) box.style.width = `${room}px`;
    } else if (y + h > above + 8) {
      if (under + h < horizon) y = under;
      else x = width - w - 20;
    }
  }
  Object.assign(box.style, { left: `${x}px`, top: `${y}px`, right: 'auto', bottom: '' });
}

interface CardProps extends PartProps {
  now: State;
  number: number;
  peak: HourPeak;
  /** The play waits, and the bar shows for how long. */
  pauses: boolean;
}

function Card({ state, texts, language, now, number, peak, pauses }: CardProps) {
  const card = useRef<HTMLElement>(null);
  const fill = useRef<HTMLElement>(null);
  /** A mouse rests on the note. */
  const held = useRef(false);
  const close = () => state.set({ note: undefined });

  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    addEventListener('keydown', key);

    const box = card.current!.parentElement!;
    const place = (frame: Frame) => lay(box, number, frame);
    const frame = currentFrame();
    if (frame) place(frame);
    const unplace = onFrame(place);

    // This runs while the note is still on the page.
    return () => {
      removeEventListener('keydown', key);
      unplace();
      const holdsFocus = () => card.current!.contains(document.activeElement);
      if (!holdsFocus()) return;
      before?.focus({ preventScroll: true });
      // What opened the note may be gone.
      if (holdsFocus()) document.querySelector<HTMLElement>('.play')?.focus({ preventScroll: true });
    };
  }, []);

  // Its frames must end before the bar goes.
  useLayoutEffect(() => {
    if (!pauses) return;
    // Time to read the note: 6 to 10 seconds.
    const words = card.current!.textContent!.trim().split(/\s+/).length;
    const total = within(1500 + 230 * words, 6000, 10_000);
    let passed = 0;
    let before: number | undefined;
    let request = requestAnimationFrame(function frame(time) {
      if (!held.current) passed += within(time - (before ?? time), 0, 100);
      before = time;
      fill.current!.style.transform = `scaleX(${Math.min(1, passed / total)})`;
      if (passed >= total) close();
      else request = requestAnimationFrame(frame);
    });
    return () => cancelAnimationFrame(request);
  }, [pauses]);

  const rest = (event: PointerEvent, rests: boolean) => {
    if (event.pointerType === 'mouse') held.current = rests;
  };

  return (
    <section ref={card} onPointerEnter={(event) => rest(event, true)} onPointerLeave={(event) => rest(event, false)}>
      <button type="button" onClick={close}>
        {pauses ? texts.note.goOn : texts.note.close}
      </button>
      <h2>{peak.name}</h2>
      <p>{texts.notes[now.place.id][peak.id]}</p>
      <p class="proof">{proof(now, number, peak, { texts, language })}</p>
      <a href={`/${language}/noms-et-origines/#nom=${peak.id}`} target="_blank" rel="noopener">
        {texts.note.card}
      </a>
      {pauses && (
        <div class="bar" aria-hidden="true">
          <i ref={fill} />
        </div>
      )}
    </section>
  );
}

/** The note of an hour peak. */
export default function Note(props: PartProps) {
  const now = useNow(props.state);
  const peak = now.note && now.place.hourPeaks[now.note.peak];
  return (
    <div class="note" aria-live="polite">
      {peak && (
        <Card key={`${now.place.id} ${peak.id}`} {...props} now={now} number={now.note!.peak} peak={peak} pauses={now.note!.pauses} />
      )}
    </div>
  );
}
