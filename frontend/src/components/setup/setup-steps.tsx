import type { ReactNode } from 'react';

import { Eyebrow } from '@/components/board/eyebrow.tsx';
import { cn } from '@/lib/utils.ts';

/** The progress: a bar per step, blue when done, and "1 of 2". */
function Progress({ done, of }: { done: number; of: number }) {
  return (
    <div className="flex flex-none items-center gap-1 font-mono text-[12px] font-semibold text-dim">
      {Array.from({ length: of }, (_, index) => (
        <i
          key={index}
          aria-hidden="true"
          className={cn('block h-1 w-7 rounded-[4px]', index < done ? 'bg-sky' : 'bg-raised')}
        />
      ))}
      <span className="ml-0.5">
        {String(done)} of {String(of)}
        <span className="sr-only"> steps done</span>
      </span>
    </div>
  );
}

/**
 * The Overview's setup panel (the setup mock): SET UP, a headline, why,
 * the progress, then its steps (SetupStep), one after another. Shown while
 * a fresh server has no key or no phone; it shrinks as steps finish.
 */
export function SetupPanel({
  title,
  children,
  intro,
  done,
  of = 2,
}: {
  title: string;
  intro: ReactNode;
  done: number;
  of?: number;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby="setup-title"
      className="rounded-panel border border-line bg-panel px-6 pt-[22px] pb-2 text-text"
    >
      <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
        <div className="min-w-0 flex-[1_1_420px]">
          <Eyebrow>Set up</Eyebrow>
          <h2 id="setup-title" className="mt-1.5 mb-1 text-hero">
            {title}
          </h2>
          <p className="m-0 max-w-[70ch] text-[14px]/5 text-dim">{intro}</p>
        </div>
        <div className="ml-auto">
          <Progress done={done} of={of} />
        </div>
      </div>
      <ol className="m-0 mt-[18px] flex list-none flex-col p-0">{children}</ol>
    </section>
  );
}

type StepState = 'current' | 'done' | 'next';

const NUMBER: Record<StepState, string> = {
  current: 'border-sky bg-sky/12 text-sky',
  done: 'border-green bg-green text-bg',
  next: 'border-line text-dim',
};

/**
 * One setup step: its number (blue while it's the one to do, a green tick
 * once done), a title and why, an action on the right, and its body (the
 * guide and key field, the pairing code) under it while it's open.
 */
export function SetupStep({
  number,
  state,
  title,
  why,
  action,
  children,
  id,
}: {
  number: number;
  state: StepState;
  title: string;
  why: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  id?: string;
}) {
  return (
    <li
      id={id}
      className="grid scroll-mt-24 grid-cols-[36px_1fr_auto] items-start gap-x-3.5 gap-y-1 border-t border-line py-4"
    >
      <span
        className={cn(
          'grid size-7 place-items-center rounded-pill border-[1.5px] font-mono text-[13px] font-semibold',
          NUMBER[state],
        )}
      >
        {state === 'done' ? (
          <>
            <span aria-hidden="true">✓</span>
            <span className="sr-only">Done:</span>
          </>
        ) : (
          String(number)
        )}
      </span>
      <div className="min-w-0">
        <h3 className="mt-[3px] mb-0.5 text-[15px]/5 font-semibold">{title}</h3>
        <p className="m-0 text-dim">{why}</p>
      </div>
      <div className="self-center">{action}</div>
      {children === undefined ? null : (
        <div className="col-span-3 mt-3 min-w-0 min-[840px]:col-start-2">{children}</div>
      )}
    </li>
  );
}
