import type { Frame } from '../hours/frame';

/** Why the way from the home page is over. */
export type End = 'landed' | 'tapped' | 'late' | 'resized' | 'lost' | 'failed';

/** The way from the home page to the hours. */
export interface Arrival {
  /** The page asks for them at once, long before its program runs. */
  files: Promise<FlightFiles>;
  /** The valley has grown and the page is on the screen. */
  shown: Promise<void>;
  isOver: boolean;
  onEnd(listener: () => void): void;
  /** The flight starts, with its first picture on the screen: `late` ends nothing any more. */
  begin(): void;
  /** Only the first call counts. */
  end(how: End): void;
}

/** What the flight loads. */
export interface FlightFiles {
  ground: ArrayBuffer;
  light: ImageBitmap;
}

/** Flies from the start picture down to the view that `frame` gives. */
export type Fly = (
  canvas: HTMLCanvasElement,
  start: HTMLImageElement,
  frame: () => Frame,
  arrival: Arrival,
  files: FlightFiles,
) => void;

declare global {
  interface Window {
    /** Only on the way from the home page, and in a browser that can fly. */
    arrival?: Arrival;
  }
}

/** What the browser tells of a visit. */
export interface Visit {
  referrer: string;
  origin: string;
  /** The `type` of a `PerformanceNavigationTiming`. */
  navigation?: string;
  /** The browser has kept the page since an earlier visit. */
  isRestored: boolean;
}

/** Whether a click on a home page has led here. The referrer also stays after a reload and on the way back. */
export function isFromHome({ referrer, origin, navigation, isRestored }: Visit) {
  if (!referrer || navigation !== 'navigate' || isRestored) return false;
  const from = new URL(referrer);
  return from.origin === origin && /^\/[a-z]{2}\/$/.test(from.pathname);
}

/**
 * Shows the start picture on the way from the home page, until a flight has landed or something ends it.
 * It runs in the head, before anything is painted. The page writes it out there together with `isFromHome`, so both
 * use nothing else of this file. `addresses` are those of the flight's files.
 */
export function arrive(isFromHome: (visit: Visit) => boolean, addresses: Record<keyof FlightFiles, string>) {
  const root = document.documentElement;
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  const comesFromHome = (isRestored: boolean) =>
    isFromHome({ referrer: document.referrer, origin: location.origin, navigation: entry?.type, isRestored });
  const canFly =
    matchMedia('(prefers-reduced-motion: no-preference)').matches &&
    'WebGL2RenderingContext' in window &&
    'DecompressionStream' in window;
  if (!canFly || !comesFromHome(false)) return;

  const loading = new AbortController();
  const load = async (address: string) => {
    const answer = await fetch(address, { signal: loading.signal });
    if (!answer.ok) throw new Error(`${address} answers ${answer.status}.`);
    return answer;
  };
  const loadGround = async () => {
    const packed = await load(addresses.ground);
    return new Response(packed.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  };
  const loadLight = async () => createImageBitmap(await (await load(addresses.light)).blob());
  const light = loadLight();
  const files = Promise.all([loadGround(), light]).then(([ground, light]) => ({ ground, light }));
  // Whoever waits for them later hears of a failure.
  files.catch(() => {});

  /**
   * Puts the start picture where the home page had its valley, which depends on the words there. Only the browser
   * knows that place: the change of page begins at it and ends at the place of the start picture.
   */
  const takePlace = () => {
    const picture = document.querySelector<HTMLElement>('#start picture')!;
    const group = `::view-transition-group(${getComputedStyle(picture).viewTransitionName})`;
    const move = document.getAnimations().find(({ effect }) => (effect as KeyframeEffect).pseudoElement === group);
    // The valley was out of sight.
    if (!move) return;
    const boxAt = (time: CSSNumberish) => {
      move.currentTime = time;
      const { width, transform, transformOrigin } = getComputedStyle(root, group);
      const { a: scale, e, f } = new DOMMatrix(transform);
      const [x, y] = transformOrigin.split(' ').map(parseFloat) as [number, number];
      return { left: e + x * (1 - scale), top: f + y * (1 - scale), width: parseFloat(width) * scale };
    };
    const now = move.currentTime ?? 0;
    const [there, here] = [boxAt(0), boxAt(move.effect!.getComputedTiming().endTime!)];
    move.currentTime = now;
    const { left, top } = getComputedStyle(picture);
    Object.assign(picture.style, {
      left: `${parseFloat(left) + there.left - here.left}px`,
      top: `${parseFloat(top) + there.top - here.top}px`,
      width: `${there.width}px`,
    });
    // These pixels do not fit a phone that is turned.
    const across = innerWidth;
    addEventListener('resize', () => innerWidth === across || arrival.end('resized'));
  };

  let transition: ViewTransition | null = null;
  const listeners: (() => void)[] = [];
  const arrival: Arrival = {
    isOver: false,
    files,
    // The program of the page can run before the change of page begins.
    shown: new Promise((resolve) => {
      if (!('onpagereveal' in window)) return document.addEventListener('DOMContentLoaded', () => resolve());
      addEventListener(
        'pagereveal',
        ({ viewTransition }) => {
          transition = viewTransition;
          if (!transition) return resolve();
          // Fails when something ends the change early, which is no error.
          transition.ready.then(takePlace).catch(() => {});
          transition.finished.finally(resolve);
          if (arrival.isOver) transition.skipTransition();
        },
        { once: true },
      );
    }),
    onEnd: (listener) => void listeners.push(listener),
    begin() {
      clearTimeout(late);
      root.classList.add('aloft');
    },
    end(how) {
      if (arrival.isOver) return;
      arrival.isOver = true;
      clearTimeout(late);
      // What has not come yet would hold up the page, and the light is large.
      loading.abort();
      light.then((picture) => picture.close(), () => {});
      transition?.skipTransition();
      root.classList.replace('flying', how === 'tapped' || how === 'resized' ? 'cut' : 'landing');
      // The page has faded in, and the finger of a tap is up.
      setTimeout(() => {
        if (root.classList.contains('aloft')) {
          const context = document.querySelector<HTMLCanvasElement>('canvas.flight')!.getContext('webgl2');
          context?.getExtension('WEBGL_lose_context')?.loseContext();
        }
        root.classList.remove('cut', 'landing', 'aloft');
        for (const part of document.querySelectorAll('#start, canvas.flight, .shield')) part.remove();
      }, 700);
      for (const listener of listeners) listener();
    },
  };
  const late = setTimeout(() => arrival.end('late'), 2500);
  const press = (event: Event) => {
    // Escape would also close the note, which the visitor has not seen yet.
    if (event.type === 'keydown' && !arrival.isOver) event.stopPropagation();
    arrival.end('tapped');
  };
  // A screen reader sends only the click.
  for (const type of ['pointerdown', 'keydown', 'click']) addEventListener(type, press, true);
  addEventListener('pageshow', ({ persisted }) => comesFromHome(persisted) || arrival.end('tapped'));

  root.classList.add('flying');
  window.arrival = arrival;
}
