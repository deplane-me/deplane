import { useMemo } from 'react';

import { Globe } from '@/components/board/globe.tsx';
import { VerdictHeader } from '@/components/board/verdict-header.tsx';
import { globeRoutes } from '@/model/globe.ts';

import { useFlights } from './queries.ts';
import { useVerdict } from './status.ts';

/**
 * The top of the Overview: the verdict over the globe with the tracked
 * flights' routes, which reaches up under the toolbar's glass and out to the
 * column's edges (its negative margins are the column's padding, in
 * AppShell: lg on a phone, pl-3 and xl from 840px; its own padding adds them
 * back, so the verdict lines up with the cards under it).
 */
export function Hero() {
  const flights = useFlights();
  const routes = useMemo(() => globeRoutes(flights ?? []), [flights]);
  const shown = useVerdict();
  return (
    <section
      aria-label="Status"
      className="relative isolate -mx-lg -mt-20 flex min-h-[420px] items-end overflow-hidden px-5 pt-28 pb-2.5 min-[840px]:-mr-xl min-[840px]:-ml-3 min-[840px]:min-h-[400px] min-[840px]:pr-7 min-[840px]:pl-4"
    >
      {/* The globe fades out at the bottom, into the cards. */}
      <div className="absolute inset-0 -z-10 [mask-image:linear-gradient(to_bottom,black_65%,transparent)]">
        <Globe
          routes={routes}
          className="absolute top-[-40%] left-1/2 w-[max(560px,135%)] -translate-x-1/2 min-[840px]:top-[-70%] min-[840px]:left-[58%] min-[840px]:w-[min(920px,95%)]"
        />
      </div>
      {/* Off the dots: a soft scrim of the page's colour behind the verdict (no edge), and a halo round each letter. */}
      <div className="relative max-w-[60ch] [text-shadow:0_0_3px_var(--color-bg),0_0_8px_var(--color-bg),0_0_16px_var(--color-bg)] before:absolute before:-inset-x-10 before:-inset-y-8 before:-z-10 before:bg-[radial-gradient(closest-side,var(--color-bg)_45%,transparent)] before:opacity-85">
        <VerdictHeader tone={shown.tone} title={shown.title} detail={shown.detail} />
      </div>
    </section>
  );
}
