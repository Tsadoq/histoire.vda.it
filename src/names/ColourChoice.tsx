import { groups, type FilterTexts } from './filter';
import type { openState } from './state';
import './Switch.css';
import './ColourChoice.css';

interface Props {
  state: ReturnType<typeof openState>;
  texts: FilterTexts['names'];
}

/** What colours the points: the theme, the kind of place or the language. */
export default function ColourChoice({ state, texts }: Props) {
  const labels = { themes: texts.themeLabel, kinds: texts.kindLabel, languages: texts.languageLabel };

  return (
    <div class="colour-choice" role="group" aria-labelledby="colour-by">
      <span id="colour-by">{texts.filter.colourBy}</span>
      <div class="switch">
        {groups.map((group) => (
          <label key={group}>
            <input
              type="radio"
              name="colour-by"
              checked={state.get().colourBy === group}
              onChange={() => state.set({ colourBy: group })}
            />
            {labels[group]}
          </label>
        ))}
      </div>
    </div>
  );
}
