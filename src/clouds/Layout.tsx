import type { ComponentChildren } from 'preact';
import type { CloudsTexts } from './state';
import './Layout.css';

interface Props {
  texts: CloudsTexts;
  /** The canvas and the names, under everything else. */
  map?: ComponentChildren;
  panel?: ComponentChildren;
  /** Above the panel. */
  note?: ComponentChildren;
  /** Above both. */
  message?: ComponentChildren;
}

/** Where each part of the page lies. The tests show single parts in it. */
export default function Layout({ texts, map, panel, note, message }: Props) {
  return (
    <>
      <div class="clouds-side">
        <div class="clouds-panel glass">
          <h1>{texts.title}</h1>
          {panel}
        </div>
        {note}
        {message}
      </div>
      {map}
    </>
  );
}
