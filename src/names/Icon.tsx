export const cross = 'M4 4l12 12M16 4L4 16';

/** A drawing of lines on a square of 20 by 20, in the colour of the text. */
export default function Icon({ path, size = 20 }: { path: string; size?: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true">
      <path d={path} fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}
