import type { Language } from '../languages';
import { counted } from '../number';
import type { Texts } from '../texts';

interface Props {
  number: number;
  language: Language;
  texts: Pick<Texts['names']['filter'], 'count' | 'noMatch'>;
}

/** Says how many names match, and says it again to a screen reader when the number changes. */
export default function FilterCount({ number, language, texts: { count, noMatch } }: Props) {
  return <span role="status">{number ? counted(language, count, number) : noMatch}</span>;
}
