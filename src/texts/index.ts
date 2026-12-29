import type { Language } from '../languages';
import en from './en.json';
import fr from './fr.json';
import it from './it.json';

/** All three together, so that a text missing in any one language is an error. */
export type Texts = typeof it & typeof fr & typeof en;

export const texts: Record<Language, Texts> = { it, fr, en };
