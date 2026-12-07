import { ICON_PATHS, type IconName } from './icons.ts';

export type { IconName } from './icons.ts';

/**
 * The app's line icons: 1.8 stroke, round caps, in currentColor. Decorative:
 * the control beside it has the words.
 */
export function Icon({
  name,
  size = 18,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}
