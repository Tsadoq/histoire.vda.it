import { test, type Page } from '@playwright/test';
import { languages } from '../../src/languages';
import { mentionsAi } from '../ai-words';
import { fileOf } from '../component/card';
import { expect, patience } from '../component/map';
import { texts } from '../component/name-list';
import { paths } from '../pages';
import { cardNamed, servedExplanations, servedNames } from './site';

test.describe.configure({ timeout: 4 * patience });
test.use({ contextOptions: { reducedMotion: 'reduce' }, actionTimeout: patience });

test.skip(
  ({ browserName, viewport }) => browserName !== 'chromium' || viewport!.width < 900,
  'the texts are the same in every browser and at every size',
);

/** Every text of the page that a visitor can see or hear, also where the page shows it only later. */
const textsOn = (page: Page) =>
  page.evaluate(() => {
    const found = [document.title];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (!walker.currentNode.parentElement!.closest('script, style')) found.push(walker.currentNode.textContent!);
    }
    for (const element of document.querySelectorAll('body *, meta[name=description]')) {
      for (const name of ['aria-label', 'title', 'alt', 'placeholder', 'content']) found.push(element.getAttribute(name) ?? '');
    }
    return found.map((text) => text.replace(/\s+/g, ' ').trim()).filter(Boolean);
  });

/** `shown` is a text of what has just opened: without it, the page was read too early. */
async function expectNoMention(page: Page, shown: string) {
  const all = await textsOn(page);
  expect(all).toContain(shown);
  // One text can stand in several elements.
  expect(all.concat(all.join(' ')).filter(mentionsAi)).toEqual([]);
}

for (const language of languages) {
  const { frame, home, names, notFound } = texts[language];
  const titles: Record<string, string> = {
    '': home.upcoming.title,
    'noms-et-origines/': names.search.label,
    'credits/': frame.credits,
    '404.html': notFound.title,
  };

  for (const path of [...paths, '404.html']) {
    test(`/${language}/${path} does not mention AI`, async ({ page }) => {
      await page.goto(`/${language}/${path}`);
      await expect(page.getByRole('contentinfo').getByRole('link', { name: frame.credits, exact: true })).toBeVisible();
      await expectNoMention(page, titles[path]!);
    });
  }

  test(`the panels and the card in ${language} do not mention AI`, async ({ page }) => {
    const { id, name, height } = await servedNames(page);
    const row = height.findIndex(Boolean);
    await page.goto(`/${language}/noms-et-origines/#nom=${id[row]}`);
    const main = page.getByRole('main');
    const card = cardNamed(page, name[row]!);
    await expect(card.getByText(names.kindLabel, { exact: true }).first()).toBeVisible();
    await expectNoMention(page, names.kindLabel);
    await card.getByRole('button', { name: names.card.views.related, exact: true }).click();
    await expect(card.locator('.card-message')).toBeVisible();
    await expectNoMention(page, names.card.views.related);
    // Only there once the map is drawn.
    await card.getByRole('button', { name: names.card.views.cut, exact: true }).click();
    await expectNoMention(page, names.cut.turn);

    await main.getByRole('button', { name: names.filter.open }).click();
    await expect(page.getByRole('dialog', { name: names.filter.title, exact: true })).toBeVisible();
    await expectNoMention(page, names.filter.title);
    await main.getByRole('button', { name: names.list.open, exact: true }).click();
    await expect(page.getByRole('dialog', { name: names.list.title, exact: true })).toBeVisible();
    await expectNoMention(page, names.list.title);
  });

  test(`no card in ${language} mentions AI`, async ({ page }) => {
    const { id } = await servedNames(page);
    /** One name for each file. */
    const files = new Map(id.map((one) => [fileOf(one, language), one]));
    const found: string[] = [];
    let cards = 0;
    for (const one of files.values()) {
      for (const [place, explanations] of Object.entries(await servedExplanations(page, one, language))) {
        cards++;
        const said = explanations.flatMap(({ text, details, source, word, given }) => [text, details, source, word, given]);
        found.push(...said.filter((text) => text && mentionsAi(text)).map((text) => `${place}: ${text}`));
      }
    }
    expect(cards).toBe(id.length);
    expect(found).toEqual([]);
  });
}
