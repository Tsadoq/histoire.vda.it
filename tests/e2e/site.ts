import type { Page } from '@playwright/test';
import type { Place, PlaceId } from '../../src/hours/types';
import type { Language } from '../../src/languages';
import type { Explanation } from '../../src/names/explanations';
import type it from '../../src/texts/it.json';
import { fileOf } from '../component/card';
import { expect } from '../component/map';

interface Names {
  id: string[];
  name: string[];
  /** 0 where the map has no ground, `null` without a position. */
  height: (number | null)[];
  kind: number[];
  themes: number[][];
  agreement: number[];
  words: { kind: (keyof typeof it.kinds)[]; themes: (keyof typeof it.themes)[]; agreement: string[] };
}

/** A data file of the site under test, which can be of a newer release than the files on this computer. */
async function served<File>(page: Page, file: string): Promise<File> {
  const response = await page.request.get(`/data/${file}`);
  expect(response.status(), file).toBe(200);
  return response.json();
}

export const servedNames = (page: Page) => served<Names>(page, 'names.json');

export const servedPlace = (page: Page, id: PlaceId) => served<Place>(page, `hours/${id}.json`);

/** The explanations of all names in the file that holds those of `id`. */
export const servedExplanations = (page: Page, id: string, language: Language) =>
  served<Record<string, Explanation[]>>(page, fileOf(id, language));

export const cardNamed = (page: Page, name: string) => page.getByRole('main').getByRole('region', { name, exact: true });
