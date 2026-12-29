/**
 * A trial that is not for the main branch: photographs the home page as the inspection does, breaks the page in the
 * browser for half of the pictures, and lets the inspection look. Ends with 1 unless it reports every broken picture and
 * no other. Runs where `inspect.ts` runs, and saves the pictures in `PICTURES_DIR`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { type Browser, chromium } from '@playwright/test';
import { described, type Fault, look, photograph, type Picture, signIn } from './inspect.ts';

/** The scenes of the home page, in the order in which the visitor meets them. */
const scenes = ['names', 'time', 'blankMap', 'fourThousanders', 'seaOfClouds', 'legends', 'road', 'castles'] as const;

type Language = 'it' | 'fr' | 'en';
type Screen = 'desktop' | 'phone';

interface Plant {
  kind: 'cut text' | 'missing part' | 'overlap';
  what: string;
  /** What breaks this one scene, and so only its picture. */
  css: string;
}

interface Shot {
  language: Language;
  screen: Screen;
  scene: (typeof scenes)[number];
  plant?: Plant;
}

const noValley = (scene: string) => `.scene.${scene} picture { visibility: hidden !important; }`;

// Each scene is broken on one screen and whole on the other.
const shots: Shot[] = [
  { language: 'it', screen: 'desktop', scene: 'names' },
  {
    language: 'fr',
    screen: 'desktop',
    scene: 'time',
    plant: {
      kind: 'cut text',
      what: 'the box of the sentence ends in the middle of its second line',
      css: '.scene.time .words p { height: 2em !important; overflow: hidden !important; }',
    },
  },
  {
    language: 'en',
    screen: 'desktop',
    scene: 'blankMap',
    plant: {
      kind: 'overlap',
      what: 'the button lies over the sentence',
      css: '.scene.blankMap .closed { position: relative !important; top: -52px !important; }',
    },
  },
  { language: 'it', screen: 'desktop', scene: 'fourThousanders' },
  { language: 'fr', screen: 'desktop', scene: 'seaOfClouds' },
  { language: 'en', screen: 'desktop', scene: 'legends' },
  {
    language: 'it',
    screen: 'desktop',
    scene: 'road',
    plant: { kind: 'missing part', what: 'the model of the valley is gone, its road and names float', css: noValley('road') },
  },
  {
    language: 'fr',
    screen: 'desktop',
    scene: 'castles',
    plant: {
      kind: 'cut text',
      what: 'the title starts left of the screen, which cuts its first letters off',
      css: '.scene.castles .words h2 { margin-left: -12vw !important; }',
    },
  },
  {
    language: 'en',
    screen: 'phone',
    scene: 'names',
    plant: {
      kind: 'cut text',
      what: 'the title is wider than the screen, which cuts its last letters off',
      css: '.scene.names .words h2 { white-space: nowrap !important; font-size: 4.25rem !important; }',
    },
  },
  { language: 'it', screen: 'phone', scene: 'time' },
  { language: 'fr', screen: 'phone', scene: 'blankMap' },
  {
    language: 'en',
    screen: 'phone',
    scene: 'fourThousanders',
    plant: { kind: 'missing part', what: 'the model of the valley is gone, its names and points float', css: noValley('fourThousanders') },
  },
  {
    language: 'it',
    screen: 'phone',
    scene: 'seaOfClouds',
    plant: {
      kind: 'overlap',
      what: 'the title lies over the sentence',
      css: '.scene.seaOfClouds .words h2 { position: relative !important; top: 48px !important; }',
    },
  },
  {
    language: 'fr',
    screen: 'phone',
    scene: 'legends',
    plant: { kind: 'missing part', what: 'the model of the valley is gone from the dark scene', css: noValley('legends') },
  },
  { language: 'en', screen: 'phone', scene: 'road' },
  { language: 'it', screen: 'phone', scene: 'castles' },
];

/** A browser whose pages get these style rules, for `photograph`, which opens its page itself. */
const withRules = (browser: Browser, css: string) =>
  ({
    async newPage(options: Parameters<Browser['newPage']>[0]) {
      const page = await browser.newPage(options);
      await page.addInitScript((rules) => {
        addEventListener('DOMContentLoaded', () => {
          const style = document.createElement('style');
          style.textContent = rules;
          document.head.append(style);
        });
      }, css);
      return page;
    },
  }) as Browser;

/** The pictures of the shots, each from a page of the inspection's own run through the home page. */
async function take(): Promise<Picture[]> {
  const browser = await chromium.launch({ args: ['--font-render-hinting=none', '--disable-lcd-text'] });
  const runs = new Map<string, Promise<Picture[]>>();
  const pictures: Picture[] = [];
  try {
    for (const { language, screen, scene, plant } of shots) {
      // A whole picture comes from a page that nothing was done to.
      const css = plant?.css ?? '';
      const key = `${language} ${screen} ${css}`;
      if (!runs.has(key)) runs.set(key, photograph(css ? withRules(browser, css) : browser, `${language}/`, screen));
      const run = await runs.get(key)!;
      // One picture of each scene and one of the end of the page.
      if (run.length !== scenes.length + 1) throw new Error(`${key}: ${run.length} pictures instead of ${scenes.length + 1}`);
      pictures.push(run[scenes.indexOf(scene)]!);
    }
  } finally {
    await browser.close();
  }
  return pictures;
}

const directory = process.env.PICTURES_DIR || 'planted-faults';

async function main() {
  const pictures = await take();
  mkdirSync(directory, { recursive: true });
  for (const [index, { language, screen, scene, plant }] of shots.entries()) {
    const name = `${String(index + 1).padStart(2, '0')}-${language}-${screen}-${scene}${plant ? '-planted' : ''}.webp`;
    writeFileSync(`${directory}/${name}`, Buffer.from(pictures[index]!.data, 'base64'));
  }

  // The two looks of `inspect.ts`: all pictures, then those that the first look found fault with.
  const signal = AbortSignal.timeout(600_000);
  const client = signIn(signal);
  const first = await look(client, pictures, signal);
  const suspicious = pictures.filter((picture) => first.some((fault) => fault.picture === picture));
  const second = suspicious.length > 0 ? await look(client, suspicious, signal) : [];

  const isIn = (faults: Fault[], { picture, kind }: Fault) =>
    faults.some((other) => other.picture === picture && other.kind === kind);
  const counted = first.filter((fault) => isIn(second, fault));

  const cell = (text: string) => text.replaceAll('|', '/').replaceAll(/\s+/g, ' ');
  const said = (faults: Fault[], picture: Picture) =>
    faults
      .filter((fault) => fault.picture === picture)
      .map(({ kind, description }) => cell(`${kind}: ${description}`))
      .join(' / ') || 'nothing';

  const rows = shots.map(({ plant }, index) => {
    const picture = pictures[index]!;
    return {
      planted: !!plant,
      reported: counted.some((fault) => fault.picture === picture),
      cells: [
        `${index + 1}. ${picture.name}`,
        plant ? `${plant.kind}: ${plant.what}` : 'none',
        said(first, picture),
        suspicious.includes(picture) ? said(second, picture) : 'not looked at',
      ],
    };
  });
  const found = rows.filter(({ planted, reported }) => planted && reported).length;
  const wrong = rows.filter(({ planted, reported }) => !planted && reported).length;
  const broken = rows.filter(({ planted }) => planted).length;

  const table = [
    '| Picture | Planted fault | Look 1 | Look 2 | Reported |',
    '| --- | --- | --- | --- | --- |',
    ...rows.map(({ cells, reported }) => `| ${[...cells, reported ? 'yes' : 'no'].join(' | ')} |`),
    '',
    `Planted faults reported: ${found} of ${broken}. Pictures without one reported: ${wrong} of ${rows.length - broken}.`,
  ].join('\n');
  console.log(table);
  writeFileSync(`${directory}/result.md`, `${table}\n`);
  for (const fault of counted) console.log(`Reported: ${described(fault).replaceAll(/\s+/g, ' ')}`);

  if (found !== 8 || wrong !== 0) process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  // Only the message, so that nothing of a request reaches the log.
  console.log(String(error).replaceAll(/\s+/g, ' ').slice(0, 600));
  process.exitCode = 1;
}
