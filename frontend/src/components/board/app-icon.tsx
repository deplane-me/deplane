import { cn } from '@/lib/utils.ts';

/**
 * The app's icon, the Mac app's (public/app-icon-*.png, from its
 * AppIcon.appiconset). Decoration: the name is always beside it. `size` in
 * px, 64 at most (the 2x file is 128).
 */
export function AppIcon({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <img
      src="/app-icon-64.png"
      srcSet="/app-icon-64.png 1x, /app-icon-128.png 2x"
      alt=""
      width={size}
      height={size}
      draggable={false}
      className={cn('flex-none select-none', className)}
    />
  );
}
