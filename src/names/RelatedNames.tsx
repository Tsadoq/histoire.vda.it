import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Language } from '../languages';
import { counted } from '../number';
import type { Texts } from '../texts';
import { loadForCard } from './explanations';
import Failed from './Failed';
import { findRelated, type Families, type Related, type RelatedColumns } from './related';
import './RelatedNames.css';

/**
 * Finds what is related to a name, once the groups of names have arrived. They load when a name is given for the first
 * time, and until they have arrived there is neither an answer nor a failure.
 */
export function useRelated(names: RelatedColumns | undefined, id: string | undefined) {
  /** `null` when they did not arrive. */
  const [families, setFamilies] = useState<Families | null>();

  useEffect(() => {
    if (id && families === undefined) {
      loadForCard<Families>('/data/families.json').then(setFamilies, () => setFamilies(null));
    }
  }, [!id, families]);

  const related = useMemo(
    () => (names && id && families ? findRelated(names, families, id) : undefined),
    [names, id, families],
  );
  return { related, hasFailed: families === null, tryAgain: () => setFamilies(undefined) };
}

interface Props extends ReturnType<typeof useRelated> {
  names: Pick<RelatedColumns, 'id' | 'x'> & { name: string[] };
  texts: Pick<Texts['names'], 'related' | 'notOnMap' | 'failed' | 'tryAgain'>;
  language: Language;
  open: (id: string) => void;
}

/** Says in the card how the related names belong to the open one, and lists them. */
export default function RelatedNames({ related, hasFailed, tryAgain, names, texts, language, open }: Props) {
  return (
    <>
      {/* Without the names, or a screen reader would read out dozens of them. */}
      <div aria-live="polite">
        {hasFailed && <Failed text={texts.failed} again={texts.tryAgain} tryAgain={tryAgain} />}
        {related && <p class="card-message">{reasonOf(related, texts.related, language)}</p>}
      </div>
      {related && related.names.length > 0 && (
        <ul class="related-names">
          {related.names.map((id) => {
            const row = names.id.indexOf(id);
            return (
              <li key={id}>
                <button
                  onClick={({ currentTarget }) => {
                    // The button goes away, and would take the focus with it.
                    currentTarget.closest('section')!.focus();
                    open(id);
                  }}
                >
                  {names.name[row]}
                  {names.x[row] == null && <span> {texts.notOnMap}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

const reasonOf = ({ reason, names }: Related, texts: Props['texts']['related'], language: Language) =>
  ({
    sameWord: counted(language, texts.count, names.length),
    nearest: texts.noneNearest,
    sameCommune: texts.noneInCommune,
    none: texts.none,
  })[reason];
