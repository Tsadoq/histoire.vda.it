import type { PartProps } from './types';

/** Under this angle of the sun, what is written over the sky is white. */
export const dark = -1.7;

interface Props extends PartProps {
  /** The height of the panel that covers the lower edge, in CSS pixels. */
  bottom: number;
}

/** The sky, the sun, the mountains and the names, and the ways to look around. */
export default function View(_props: Props) {
  return (
    <div class="view">
      <canvas class="sky" aria-hidden="true" />
      <canvas class="mountains" aria-hidden="true" />
      <canvas class="names" aria-hidden="true" />
    </div>
  );
}
