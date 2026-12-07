import { lazy, Suspense, useSyncExternalStore } from 'react';

import { cn } from '@/lib/utils.ts';
import { drawsGlobe, type GlobeRoute } from '@/model/globe.ts';

// The canvas and cobe (WebGL) load only when the globe is drawn.
const GlobeCanvas = lazy(() => import('./globe-canvas.tsx'));

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const DARK_SCHEME = '(prefers-color-scheme: dark)';

const media = (query: string) =>
  typeof globalThis.matchMedia === 'function' ? globalThis.matchMedia(query) : undefined;

let webgl: boolean | undefined;

/** Whether this browser can draw WebGL, asked once. */
function hasWebgl(): boolean {
  if (webgl === undefined) {
    try {
      const canvas = document.createElement('canvas');
      webgl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) !== null;
    } catch {
      webgl = false;
    }
  }
  return webgl;
}

/** Calls back when the motion setting, the device's scheme or the page's theme changes. */
function subscribe(changed: () => void): () => void {
  const queries = [media(REDUCED_MOTION), media(DARK_SCHEME)];
  for (const query of queries) {
    query?.addEventListener('change', changed);
  }
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  return () => {
    for (const query of queries) {
      query?.removeEventListener('change', changed);
    }
    observer.disconnect();
  };
}

/** Whether the globe is drawn now; with no matchMedia (not a real browser), never. */
function drawsNow(): boolean {
  const motion = media(REDUCED_MOTION);
  if (motion === undefined) {
    return false;
  }
  return drawsGlobe({ webgl: hasWebgl(), reducedMotion: motion.matches });
}

/** The theme the page is in: data-theme light, system on a light device, else dark. */
function darkNow(): boolean {
  const theme = document.documentElement.dataset.theme;
  if (theme === 'light') {
    return false;
  }
  if (theme === 'system') {
    return media(DARK_SCHEME)?.matches ?? true;
  }
  return true;
}

const never = () => false;

/** The globe's still picture: the Earth as a gradient, lit from below, in the page's theme. */
function StillGlobe({ dark }: { dark: boolean }) {
  return (
    <div
      className={cn(
        'size-full rounded-full',
        dark
          ? 'bg-[radial-gradient(circle_at_42%_78%,#2a6aa8_0%,#174a7d_22%,#0c2846_46%,#071321_66%,var(--color-bg)_72%)] shadow-[0_30px_160px_rgb(111_183_255/0.18)]'
          : 'bg-[radial-gradient(circle_at_42%_78%,#dbe8f5_0%,#cfe0f1_30%,#e3ebf3_55%,var(--color-bg)_72%)] shadow-[inset_0_0_0_1px_rgb(43_120_204/0.12)]',
      )}
    />
  );
}

/**
 * The Overview's backdrop: the Earth turning slowly towards the tracked
 * flights, their routes as arcs (sky in the air, ink still to fly), the
 * one in the air where it was last seen. Drawn with cobe (WebGL), loaded
 * only when it's drawn; a still gradient instead with reduced motion, no
 * WebGL, or `still`. A picture behind the panels: hidden from screen
 * readers, never clicked. Size and place it with `className`.
 */
export function Globe({
  routes,
  still = false,
  className,
}: {
  routes: GlobeRoute[];
  still?: boolean;
  className?: string;
}) {
  const draws = useSyncExternalStore(subscribe, still ? never : drawsNow, never);
  const dark = useSyncExternalStore(subscribe, darkNow, () => true);
  return (
    <div aria-hidden="true" className={cn('pointer-events-none aspect-square', className)}>
      {draws ? (
        <Suspense fallback={null}>
          <GlobeCanvas routes={routes} dark={dark} />
        </Suspense>
      ) : (
        <StillGlobe dark={dark} />
      )}
    </div>
  );
}
