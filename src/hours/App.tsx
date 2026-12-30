import type { ComponentChildren, Ref } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Days, HourPeaks, Slider, Times } from './DayAndTime';
import Note from './Note';
import { opening } from './place';
import Places from './Places';
import Play from './Play';
import { openState, useNow, type HoursState, type State } from './state';
import { sunAt } from './sun';
import { TodayButton, WayOut } from './Today';
import type { HoursTexts, PartProps, Place } from './types';
import View, { dark } from './View';
import './App.css';

interface LayoutProps {
  texts: HoursTexts;
  /** Without one, as before a place is there, the colours are those of the day. */
  now?: State;
  panel?: Ref<HTMLDivElement>;
  view?: ComponentChildren;
  /** What the page itself lays over the mountains and under their names. */
  children?: ComponentChildren;
  /** Under the title, over the sky. */
  head?: ComponentChildren;
  note?: ComponentChildren;
  controls?: ComponentChildren;
  /** The last row of the panel. */
  time?: ComponentChildren;
}

/** The colours of what is written over the sky, where they differ from those of the day in `App.css`. */
function overSky({ moment, place }: State) {
  const { angle } = sunAt(moment, place);
  if (angle < dark) return { '--over-sky': '#fff', '--over-sky-soft': '#e6e9f0' };
  // A low sun makes the sky too dark for the grey.
  return angle < 8 ? { '--over-sky-soft': '#1d1d1f' } : {};
}

/** Where each part of the page lies. The tests show single parts in it. */
export function Layout({ texts, now, panel, view, children, head, note, controls, time }: LayoutProps) {
  return (
    <div class="hours" style={now && overSky(now)}>
      <section class="scene" aria-label={texts.scene}>
        {view}
        {children}
        <div class="head">
          <h1>{texts.title}</h1>
          {head}
        </div>
        {note}
        <div ref={panel} class="panel glass">
          {controls}
          {time && <div class="time">{time}</div>}
        </div>
      </section>
      <p class="left-out">{texts.leftOut}</p>
    </div>
  );
}

/** How much of the scene the panel covers, from its lower edge. */
function useCovered() {
  const panel = useRef<HTMLDivElement>(null);
  const [covered, setCovered] = useState(0);
  useEffect(() => {
    const scene = panel.current!.parentElement!;
    const observer = new ResizeObserver(() => setCovered(scene.clientHeight - panel.current!.offsetTop));
    observer.observe(scene);
    observer.observe(panel.current!);
    return () => observer.disconnect();
  }, []);
  return { panel, covered };
}

interface Props extends Omit<PartProps, 'state'> {
  children?: ComponentChildren;
}

/** The program of the hours page. */
export default function App({ language, texts, children }: Props) {
  const [state, setState] = useState<HoursState>();
  const now = useNow(state);
  const { panel, covered } = useCovered();

  // The first place that arrives opens the page. From then on the parts change the state.
  const open = (place: Place) => setState(openState({ live: false, playing: false, ...opening(place) }));

  const shared = { language, texts };
  const part = state && { ...shared, state };
  return (
    <Layout
      texts={texts}
      now={now}
      panel={panel}
      view={part && <View {...part} bottom={covered} />}
      head={
        part && (
          <>
            <Times {...part} />
            <WayOut {...part} />
          </>
        )
      }
      note={part && <Note {...part} />}
      controls={
        <>
          <Places {...shared} state={state} open={open} />
          {part && (
            <>
              <HourPeaks {...part} />
              <Days {...part}>
                <TodayButton {...part} />
              </Days>
            </>
          )}
        </>
      }
      time={
        part && (
          <>
            <Play {...part} />
            <Slider {...part} />
          </>
        )
      }
    >
      {children}
    </Layout>
  );
}
