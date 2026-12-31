import { execFileSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import { afterAll, expect, test } from 'vitest';
import { touchedPages } from '../../scripts/inspect';
import { checkOut, type Editor, removeCheckout } from '../checkout';
import { paths } from '../pages';

// In a git hook they lead every git command, also one in another folder, to the repository of the hook.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name];

afterAll(removeCheckout);

const inEachLanguage = (...paths: string[]) => ['en', 'fr', 'it'].flatMap((language) => paths.map((path) => `${language}/${path}`));
const home = inEachLanguage('');
const credits = inEachLanguage('credits/');
const names = inEachLanguage('noms-et-origines/');
const hours = inEachLanguage('heure-sur-les-montagnes/');
const clouds = inEachLanguage('mer-de-nuages/');
const all = inEachLanguage(...paths, '404');

test.each<[string, (editor: Editor) => void, string[]]>([
  ['the credits text', ({ reword }) => reword('credits.uses.terrain'), credits],
  // One of them is also the title of the names page.
  ['the texts of the home page', ({ reword }) => reword('home.pages.names.title'), [...home, ...names]],
  ['the texts of the frame', ({ reword }) => reword('frame.credits'), all],
  ['the home page', ({ touch }) => touch('src/components/home/Scene.astro'), home],
  ['the map', ({ touch }) => touch('src/map/terrain.ts'), [...names, ...clouds]],
  ['the files of the names', ({ touch }) => ['pages/[lang]/noms-et-origines/index.astro', 'names/App.tsx'].forEach((file) => touch(`src/${file}`)), names],
  ['the files of the clouds', ({ touch }) => ['pages/[lang]/mer-de-nuages/index.astro', 'clouds/App.tsx'].forEach((file) => touch(`src/${file}`)), clouds],
  ['the texts of the clouds', ({ reword }) => reword('clouds.title'), clouds],
  ['the ways to close a part', ({ touch }) => touch('src/names/closing.ts'), [...names, ...clouds]],
  ['the close button', ({ touch }) => touch('src/names/CloseButton.css'), [...names, ...clouds]],
  ['the icons of the buttons', ({ touch }) => touch('src/names/Icon.tsx'), [...names, ...clouds]],
  [
    'the files of the hours',
    ({ touch }) =>
      ['pages/[lang]/heure-sur-les-montagnes/index.astro', 'hours/App.tsx', 'flight/fly.ts', 'pictures/hours/aosta.webp', 'styles/arrival.css']
        .forEach((file) => touch(`src/${file}`)),
    hours,
  ],
  ['the texts of the hours', ({ reword }) => reword('hours.title'), hours],
  ['the valley that the home page and the hours show', ({ touch }) => touch('src/components/Valley.astro'), [...home, ...hours]],
  ['the change from one page into another', ({ touch }) => touch('src/styles/transition.css'), [...home, ...names, ...hours, ...clouds]],
  ['shared code', ({ touch }) => touch('src/layouts/Page.astro'), all],
  ['the tests, the notes and the workflow', ({ touch }) => ['README.md', 'docs/iphone.md', 'tests/new.ts', '.github/new.yml'].forEach(touch), []],
  ['several pages', ({ touch, reword }) => (touch('src/pages/[lang]/credits/index.astro'), reword('home.scroll')), [...home, ...credits, ...names]],
])('a change in %s', (_, change, pages) => {
  const folder = checkOut(change);
  const filesBefore = execFileSync('git', ['rev-parse', 'HEAD^1^{tree}'], { cwd: folder, encoding: 'utf8' }).trim();

  expect(touchedPages(folder, filesBefore).toSorted()).toEqual(pages.toSorted());
});

// A version that was put online by hand can have no files that git knows.
test('every page counts as changed when the files before are unknown', () => {
  expect(touchedPages(checkOut(({ touch }) => touch('README.md')), '').toSorted()).toEqual(all.toSorted());
});

// The list in the script stays right only until another page imports one of these files.
test.each([
  [/components\/home\/|home\.css/, /^src\/(pages\/\[lang\]\/index\.astro|components\/home\/)/],
  [/\/names\/(?!(closing|CloseButton|Icon)\b)/, /^src\/(pages\/\[lang\]\/noms-et-origines|names)\//],
  [/\/names\/(closing|CloseButton|Icon)\b/, /^src\/(pages\/\[lang\]\/(noms-et-origines|mer-de-nuages)|names|clouds|map)\//],
  [/\/clouds\//, /^src\/(pages\/\[lang\]\/mer-de-nuages|clouds)\//],
  [/\/map\//, /^src\/(pages\/\[lang\]\/(noms-et-origines|mer-de-nuages)|names|clouds|map)\//],
  [/\/(hours|flight)\/|arrival\.css/, /^src\/(pages\/\[lang\]\/heure-sur-les-montagnes|hours|flight)\//],
  [/Valley\.astro/, /^src\/(pages\/\[lang\]\/(heure-sur-les-montagnes\/)?index\.astro$|components\/home\/)/],
  [/transition\.css/, /^src\/pages\/\[lang\]\/((noms-et-origines|heure-sur-les-montagnes|mer-de-nuages)\/)?index\.astro$/],
])('only the pages that the script names for %s import it', (folder, page) => {
  const others = globSync('src/**/*.{astro,ts,tsx,css}').filter((file) => !page.test(file));
  const imports = others.filter((file) => (readFileSync(file, 'utf8').match(/['"]\..*?['"]/g) ?? []).some((name) => folder.test(name)));
  expect(imports).toEqual([]);
});
