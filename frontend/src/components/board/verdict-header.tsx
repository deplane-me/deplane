import type { ReactNode } from 'react';

import { ToneDot } from './tone-dot.tsx';
import type { Tone } from './tone.ts';

/**
 * The Overview's verdict: the tone dot with its halo, the title ("All
 * normal"), a sentence of why. One per app. An h2: the toolbar holds the
 * page's h1.
 */
export function VerdictHeader({
  tone,
  title,
  detail,
}: {
  tone: Tone;
  title: string;
  detail?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <h2 className="m-0 flex items-center gap-md text-hero text-text">
        <ToneDot tone={tone} halo />
        {title}
      </h2>
      {/* The text colour at 80%, not dim: it sits over the globe's dots (AA with room, either theme). */}
      {detail === undefined ? null : <p className="m-0 text-[14px]/5 text-text/80">{detail}</p>}
    </div>
  );
}
