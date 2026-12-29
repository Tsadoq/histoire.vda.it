import type { Texts } from '../texts';
import Icon from './Icon';
import type { openState } from './state';
import './Switch.css';
import './FilterForm.css';

interface Props {
  state: ReturnType<typeof openState>;
  texts: Texts['names']['filter']['form'];
}

const forms = [
  { form: 'buttons', picture: 'M4.5 3.5h5a2.75 2.75 0 0 1 0 5.5h-5a2.75 2.75 0 0 1 0-5.5zM10.5 11h5a2.75 2.75 0 0 1 0 5.5h-5a2.75 2.75 0 0 1 0-5.5z' },
  { form: 'sentence', picture: 'M2 5h16M2 10h11M2 15h14' },
] as const;

/** The switch between the two forms of the filter. */
export default function FilterForm({ state, texts }: Props) {
  return (
    <div class="filter-form switch" role="group" aria-label={texts.label}>
      {forms.map(({ form, picture }) => (
        <label key={form}>
          <input
            type="radio"
            name="filter-form"
            aria-label={texts[form]}
            checked={state.get().form === form}
            // The filter's panel and the list of names close with the form.
            onChange={() => state.set({ form, panel: undefined })}
          />
          <Icon path={picture} />
          <span>{texts[form]}</span>
        </label>
      ))}
    </div>
  );
}
