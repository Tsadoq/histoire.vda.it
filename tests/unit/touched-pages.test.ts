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
const all = inEachLanguage(...paths, '404');

test.each<[string, (editor: Editor) => void, string[]]>([
  ['the credits text', ({ reword }) => reword('credits.uses.terrain'), credits],
  // One of them is also the title of the names page.
  ['the texts of the home page', ({ reword }) => reword('home.pages.names.title'), [...home, ...names]],
  ['the texts of the names page', ({ reword }) => reword('names.close'), names],
  ['the text of the 404 page', ({ reword }) => reword('notFound.text'), inEachLanguage('404')],
  ['the texts of the frame', ({ reword }) => reword('frame.credits'), all],
  ['a new group of texts', ({ addTexts }) => addTexts('timeline'), all],
  ['the home page', ({ touch }) => touch('src/components/home/Scene.astro'), home],
  ['the map', ({ touch }) => touch('src/map/terrain.ts'), names],
  ['shared code', ({ touch }) => touch('src/layouts/Page.astro'), all],
  ['a file that no line names', ({ touch }) => touch('src/scripts/new.ts'), all],
  ['the tests, the notes and the workflow', ({ touch }) => ['README.md', 'tests/new.ts', '.github/new.yml'].forEach(touch), []],
  ['several pages', ({ touch, reword }) => (touch('src/pages/[lang]/credits/index.astro'), reword('home.scroll')), [...home, ...credits, ...names]],
  // Git lists a moved file under its new name only, unless asked for both.
  ['a file that moves away', ({ move }) => move('src/styles/home.css', 'tests/home.css'), home],
  ['a language that goes', ({ move }) => move('src/texts/en.json', 'tests/en.json'), all],
])('a change in %s', (_, change, pages) => {
  expect(touchedPages(checkOut(change)).toSorted()).toEqual(pages.toSorted());
});

// The list in the script stays right only until another page imports one of these files.
test.each([
  [/components\/home\/|home\.css/, /^src\/(pages\/\[lang\]\/index\.astro|components\/home\/)/],
  [/\/(names|map)\//, /^src\/(pages\/\[lang\]\/noms-et-origines|names|map)\//],
])('only the page of %s imports it', (folder, page) => {
  const others = globSync('src/**/*.{astro,ts,tsx,css}').filter((file) => !page.test(file));
  const imports = others.filter((file) => (readFileSync(file, 'utf8').match(/['"]\..*?['"]/g) ?? []).some((name) => folder.test(name)));
  expect(imports).toEqual([]);
});
