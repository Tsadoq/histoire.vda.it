import { useNow, type PartProps } from './state';

/** The note of the open place. Without one it shows nothing. */
export default function PlaceNote({ state }: PartProps) {
  const { place } = useNow(state);
  if (!place) return null;

  return <section class="place-note card glass" />;
}
