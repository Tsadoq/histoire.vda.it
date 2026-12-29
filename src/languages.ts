export const languages = ['it', 'fr', 'en'] as const;

export type Language = (typeof languages)[number];

/** The language of a page whose visitor has none of the three. */
export const defaultLanguage: Language = 'en';

/** One page for each language, for the files under `src/pages/[lang]/`. */
export function getStaticPaths() {
  return languages.map((lang) => ({ params: { lang } }));
}
