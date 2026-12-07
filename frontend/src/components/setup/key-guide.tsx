import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';

import { buttonVariants } from '@/components/ui/button.tsx';
import { cn } from '@/lib/utils.ts';

import { GuideCards, OutLink } from './guide-cards.tsx';
import {
  type FlightAwareGuide,
  flightAwareGuide,
  FREE_USE,
  GUIDE_FALLBACK,
  GUIDE_PAGE,
} from './guide.ts';

/** Settings' key label with no key: "Not set", in grey (the sidebar's card says preview). */
export function NoKeyLabel() {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      AeroAPI key
      <span className="text-note font-normal text-dim">Not set</span>
    </span>
  );
}

const row =
  'flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-[12px] border border-line px-3 py-2.5 text-dim';

/**
 * How to get a key, under Settings' key field while there's no key (the
 * one place it's shown: the Overview's card links there), from the website
 * (guide.ts): its title and summary on one line, and Show the Guide opens
 * its steps as cards, two across there (four on a wider page), with its
 * notes and a link to the whole page. While it's
 * read, and when it can't be (offline, say), one line and a button to the
 * website's page instead. Either way, a quiet line under it: what the
 * Personal plan includes free (guide.ts's FREE_USE).
 */
export function KeyGuide({
  columns = 4,
  level = 4,
  className,
}: {
  columns?: 2 | 4;
  level?: 3 | 4;
  className?: string;
}) {
  const guide = useQuery(flightAwareGuide());
  return (
    <div className={className}>
      {guide.data === undefined ? (
        <GuideFallback />
      ) : (
        <FoldedGuide guide={guide.data} columns={columns} level={level} />
      )}
      <p className="m-0 mt-2 px-3 text-[12px]/4 text-dim">{FREE_USE}</p>
    </div>
  );
}

/** The guide as the website has it, folded to its title and summary until asked for. */
export function FoldedGuide({
  guide,
  columns = 4,
  level = 4,
}: {
  guide: FlightAwareGuide;
  columns?: 2 | 4;
  level?: 3 | 4;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <div className={row}>
        <p className="m-0 min-w-0 flex-[1_1_260px]">
          <b className="font-semibold text-text">{guide.title}</b>
          {': '}
          {guide.summary}
        </p>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          className="ml-auto cursor-pointer border-0 bg-transparent p-0 font-semibold text-sky hover:underline"
          onClick={() => {
            setOpen(!open);
          }}
        >
          {open ? 'Hide the guide' : 'Show the guide'}
          <span aria-hidden="true"> {open ? '▴' : '▾'}</span>
        </button>
      </div>
      <div id={id} hidden={!open} className={cn(open && 'mt-3 flex flex-col gap-3')}>
        <GuideCards steps={guide.steps} columns={columns} level={level} />
        {guide.notes.length === 0 ? null : (
          <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-[12px]/4 text-dim">
            {guide.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
        <div>
          <OutLink href={guide.url}>Open the full guide</OutLink>
        </div>
      </div>
    </>
  );
}

/** With no guide to show: one line, and the website's page. */
export function GuideFallback() {
  return (
    <div className={row}>
      <p className="m-0 min-w-0 flex-[1_1_260px]">{GUIDE_FALLBACK}</p>
      <a
        href={GUIDE_PAGE}
        target="_blank"
        rel="noreferrer"
        className={cn(buttonVariants({ variant: 'bordered', size: 'small' }), 'ml-auto')}
      >
        Open the full guide ↗
      </a>
    </div>
  );
}
