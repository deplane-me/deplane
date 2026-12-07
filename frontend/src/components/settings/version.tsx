import { Fragment } from 'react';

import { KeyValueRow } from '@/components/board/key-value-row.tsx';
import { StatusTag } from '@/components/board/status-tag.tsx';
import { valueOrDash } from '@/model/text.ts';
import {
  releaseUrl,
  updatesText,
  upgradeSteps,
  UPGRADING_URL,
  versionParts,
} from '@/model/version.ts';

// Settings › Server's Version and Updates rows (model/version.ts has the
// words and links): which build this is, linked to where it came from on
// GitHub, and whether a newer release is out. The server asks GitHub
// (serverInfo.updates), never this page; it never updates itself.

/** A link here: sky and underlined, so it reads as one among the dim values (axe: not by colour alone). */
const LINK = 'text-sky underline underline-offset-2';

/** The Version row: "0.2.0" linked to its release, or "0.2.1-dev · 95-81a4937" to its commit. */
export function VersionRow({ release, build }: { release?: string; build?: string }) {
  if (release === undefined || build === undefined) {
    return (
      <KeyValueRow label="Version" mono>
        {valueOrDash(null)}
      </KeyValueRow>
    );
  }
  return (
    <KeyValueRow label="Version" mono>
      {versionParts(release, build).map((part, i) => (
        <Fragment key={part.text}>
          {i > 0 ? ' · ' : null}
          {part.href === null ? (
            <span>{part.text}</span>
          ) : (
            <a className={LINK} href={part.href} target="_blank" rel="noreferrer">
              {part.text}
            </a>
          )}
        </Fragment>
      ))}
    </KeyValueRow>
  );
}

/** What serverInfo.updates says, as the Updates row reads it. */
export interface UpdatesInfo {
  status: string;
  latest: { version: string; url: string } | null;
  releasesBehind?: number | null;
  problem: string | null;
}

/**
 * The Updates row: "Up to date", "0.2.0 available" with how to take it on
 * this platform, "Ahead of latest release", "Couldn’t check" (and why).
 */
export function UpdatesRows({ updates, platform }: { updates?: UpdatesInfo; platform?: string }) {
  if (updates === undefined) {
    return (
      <KeyValueRow label="Updates" mono>
        {valueOrDash(null)}
      </KeyValueRow>
    );
  }
  const { text, tone } = updatesText(
    updates.status,
    updates.latest?.version ?? null,
    updates.releasesBehind ?? null,
  );
  const latest = updates.latest;
  return (
    <>
      <div className="flex min-h-5 flex-wrap items-center gap-md px-lg py-md">
        <span className="flex-1">Updates</span>
        <span className="flex items-center gap-sm">
          <StatusTag tone={tone}>{text}</StatusTag>
          {latest !== null && (updates.status === 'AHEAD' || updates.status === 'UP_TO_DATE') ? (
            <a
              className={`font-mono text-time ${LINK}`}
              href={latest.url}
              target="_blank"
              rel="noreferrer"
              aria-label={`Latest release, ${latest.version}`}
            >
              {latest.version}
            </a>
          ) : null}
        </span>
      </div>
      {updates.status === 'AVAILABLE' && latest !== null ? (
        <Available version={latest.version} url={latest.url} platform={platform ?? 'other'} />
      ) : null}
      {updates.status === 'UNKNOWN' && updates.problem !== null ? (
        <p className="m-0 px-lg py-md text-note text-dim">{updates.problem}</p>
      ) : null}
      {updates.status === 'OFF' ? (
        <p className="m-0 px-lg py-md text-note text-dim">
          UPDATE_CHECK=off: the server doesn’t ask GitHub for new releases.
        </p>
      ) : null}
    </>
  );
}

/** A newer release: what changed, and how to take it here. */
function Available({ version, url, platform }: { version: string; url: string; platform: string }) {
  return (
    <div className="flex flex-col gap-sm px-lg py-md text-note text-dim">
      <a className={LINK} href={url || releaseUrl(version)} target="_blank" rel="noreferrer">
        What’s new in {version}
      </a>
      {upgradeSteps(platform, version).map((step) =>
        'command' in step ? (
          <code
            key={step.command}
            className="block overflow-x-auto rounded-sm bg-raised px-sm py-xs font-mono text-code text-text"
          >
            {step.command}
          </code>
        ) : (
          <p key={step.words} className="m-0">
            {step.words}
          </p>
        ),
      )}
      <a className={LINK} href={UPGRADING_URL} target="_blank" rel="noreferrer">
        How to upgrade
      </a>
    </div>
  );
}
