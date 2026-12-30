import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect } from '../component/map';

const rules = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

const faultsIn = (violations: Awaited<ReturnType<AxeBuilder['analyze']>>['violations']) =>
  violations.flatMap(({ id, nodes }) => nodes.map(({ html }) => `${id}: ${html}`));

/**
 * Checks the whole page, as it shows now. Returns the texts whose contrast axe could not judge, which pass
 * without a word.
 */
export async function expectNoFault(page: Page, where: string) {
  // The first picture of the screen gives the words their place in the scroll, and hides those of other scenes.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  // Half transparent, words on their way have another contrast.
  await expect
    .poll(() => page.evaluate(() => document.getAnimations().filter(({ timeline, playState }) => timeline === document.timeline && playState === 'running').length))
    .toBe(0);
  const { violations } = await new AxeBuilder({ page }).withTags(rules).disableRules('color-contrast').analyze();
  // Axe judges no contrast over a picture, under a control or where two boxes meet, and gives the whole rule up where it
  // meets `plus-lighter`.
  const style = await page.addStyleTag({
    content: `
      main :is(picture, canvas, .map-labels), .switch input { visibility: hidden !important }
      main .words { position: relative !important; z-index: 9 !important }
      .note button { position: static !important }
      /* The box of the times ends inside the note's text. They were judged while no note was open. */
      .hours:has(.note section) .head { visibility: hidden !important }
      * { mix-blend-mode: normal !important }`,
  });
  const { violations: pale, passes, incomplete } = await new AxeBuilder({ page }).withRules('color-contrast').analyze();
  await style.evaluate((element) => (element as HTMLStyleElement).remove());
  // Soft, so that one run tells the faults of every state.
  expect.soft(faultsIn([...violations, ...pale]), where).toEqual([]);
  // Without a pass the rule has judged nothing.
  expect.soft(passes.map(({ id }) => id), `${where}: contrast`).toContain('color-contrast');
  return incomplete.flatMap(({ nodes }) => nodes.map(({ html }) => html));
}
