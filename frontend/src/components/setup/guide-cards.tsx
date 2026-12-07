import { useState } from 'react';

import { cn } from '@/lib/utils.ts';

import type { GuideStep } from './guide.ts';

/** What a step's screenshot shows: its alt text, and the dashed box's caption. */
const shows = (step: GuideStep) => step.imageAlt ?? step.title;

/**
 * A step's screenshot (from the website, guide.ts) once it has loaded;
 * until then, and for good when it doesn't load, a dashed box where it goes.
 * The image waits hidden, so a missing one never shows as broken.
 */
function Shot({ step }: { step: GuideStep }) {
  const [loaded, setLoaded] = useState<string | null>(null);
  const image = step.image;
  const shown = image !== null && loaded === image;
  return (
    <>
      {image === null ? null : (
        <img
          src={image}
          alt={shows(step)}
          hidden={!shown}
          ref={(element) => {
            // Already loaded (from the cache) before React listened.
            if (element !== null && element.complete && element.naturalWidth > 0) {
              setLoaded(element.getAttribute('src'));
            }
          }}
          onLoad={(event) => {
            setLoaded(event.currentTarget.getAttribute('src'));
          }}
          onError={() => {
            setLoaded(null);
          }}
          className="aspect-[16/10] w-full rounded-[8px] border border-line object-cover"
        />
      )}
      {shown ? null : <Placeholder step={step} />}
    </>
  );
}

/** The dashed box saying what the screenshot shows. */
function Placeholder({ step }: { step: GuideStep }) {
  return (
    <div
      className="grid aspect-[16/10] w-full place-items-center rounded-[8px] border-[1.5px] border-dashed border-line p-2 text-center text-[11px]/[15px] text-dim"
      style={{
        background:
          'repeating-linear-gradient(135deg, transparent 0 10px, color-mix(in srgb, var(--color-text) 2%, transparent) 10px 20px)',
      }}
    >
      <div>
        <b className="block font-semibold">Screenshot</b>
        {shows(step)}
      </div>
    </div>
  );
}

/** A link out, in a new tab. */
export function OutLink({ href, children }: { href: string; children: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="text-note font-semibold text-sky no-underline hover:underline"
    >
      {children} ↗
    </a>
  );
}

/**
 * How to get a FlightAware key, as numbered cards (the website's guide,
 * guide.ts): each a title, a screenshot, a sentence and a link. Four across
 * in the setup panel, two in Settings; one on a phone.
 */
export function GuideCards({
  steps,
  columns = 4,
  level = 4,
}: {
  steps: readonly GuideStep[];
  columns?: 2 | 4;
  /** The cards' heading level: under a step's h3 on the Overview, under Settings' h2 there. */
  level?: 3 | 4;
}) {
  const Heading = level === 3 ? 'h3' : 'h4';
  return (
    <ol
      className={cn(
        'm-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2',
        columns === 4 && 'xl:grid-cols-4',
      )}
    >
      {steps.map((step, index) => (
        <li
          key={step.title}
          className="flex min-w-0 flex-col gap-2 rounded-[12px] border border-line bg-well p-3"
        >
          <Heading className="m-0 flex items-baseline gap-2 text-[13px] font-semibold">
            <span className="font-mono text-[11px] text-dim">{String(index + 1)}</span>
            {step.title}
          </Heading>
          <Shot step={step} />
          <p className="m-0 text-[12px]/4 text-dim">{step.text}</p>
          {step.link === null ? null : (
            <div className="mt-auto">
              <OutLink href={step.link.href}>{step.link.label}</OutLink>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
