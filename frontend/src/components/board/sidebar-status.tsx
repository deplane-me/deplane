import type { ComponentPropsWithRef } from 'react';

import { cn } from '@/lib/utils.ts';

import { AppIcon } from './app-icon.tsx';
import { ToneDot } from './tone-dot.tsx';
import type { Tone } from './tone.ts';

/** The box's outline: the tone's colour at 35%, only when something's wrong (late, broken, air). */
const toneOutline: Record<Tone, string> = {
  ok: 'border-transparent',
  neutral: 'border-transparent',
  late: 'border-amber/35',
  broken: 'border-red/35',
  air: 'border-sky/35',
};

/** The verdict's line: dim while all's well (or nothing to say), the tone's colour otherwise. */
const toneLine: Record<Tone, string> = {
  ok: 'text-dim',
  neutral: 'text-dim',
  late: 'text-amber',
  broken: 'text-red',
  air: 'text-sky',
};

type SidebarStatusProps = {
  tone: Tone;
  /** The verdict in a few words: "All normal", "iPhone not seen for 3 days". */
  title: string;
  /** The tooltip: the verdict's sentence, the host, the version. */
  help?: string;
  href?: string;
} & Omit<ComponentPropsWithRef<'a'>, 'children' | 'title'>;

/**
 * The sidebar's top (the Mac's SidebarStatusCard): the app's icon, its name
 * and the Overview's verdict in a word, and the verdict's dot. A link to the
 * Overview, which says it at length. Grey while all's well; outlined in the
 * tone when it isn't. Anchor props pass through (`createLink`).
 */
export function SidebarStatus({
  tone,
  title,
  help,
  href = '#',
  className,
  ...anchor
}: SidebarStatusProps) {
  return (
    <a
      {...anchor}
      href={href}
      title={help}
      className={cn(
        'mx-0.5 mb-2.5 flex items-center gap-2.5 rounded-[12px] border bg-field py-2 pr-md pl-1.5 text-text no-underline hover:bg-raised',
        toneOutline[tone],
        className,
      )}
    >
      <AppIcon size={36} />
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        {/* Heard as "Deplane Server, All normal": the name is the text, as seen. */}
        <span className="truncate text-[13px] font-semibold">
          {/* An inline comma of no size: sr-only's absolute box would be heard as "Server , All". */}
          Deplane Server<span className="text-[0px]">,</span>
        </span>{' '}
        <span className={cn('truncate text-small', toneLine[tone])}>{title}</span>
      </span>
      <ToneDot tone={tone} halo className="size-2" />
    </a>
  );
}
