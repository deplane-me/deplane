import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';

// How to get a FlightAware key: the guide the setup panel and Settings show
// while there's no key. Its words, links and screenshots are the website's
// (https://deplane.me/flightaware/), read from its guide.json each time the
// page loads, so they change without a release: nothing of the guide's is
// in this repo. When it can't be read (offline, a new version this page
// doesn't know), one line and a button to the website's page instead.

/** The website's guide, version 1. The one place the web UI names it. */
export const GUIDE_URL = 'https://deplane.me/flightaware/guide.json';

/** The website's page for the guide, beside guide.json: the fallback's button. */
export const GUIDE_PAGE = new URL('./', GUIDE_URL).href;

/**
 * Under the guide, quietly, wherever it shows: what AeroAPI's Personal plan
 * includes free. FlightAware's figure (https://www.flightaware.com/commercial/aeroapi/,
 * checked December 2026: "up to $5 free per month, or $10 free per month for
 * ADS-B feeders"); the Mac app says the same (KeyGuide.freeUseText).
 */
export const FREE_USE =
  'AeroAPI’s Personal plan includes $5 of free use every month, plenty for one person following many flights; Deplane’s spend caps stop polling at the limits you set.';

/** What the setup says when the guide can't be read. */
export const GUIDE_FALLBACK =
  'A FlightAware key gives you real flights: about 10 minutes on FlightAware’s site.';

const step = z.object({
  title: z.string(),
  text: z.string(),
  /** An absolute URL; one that doesn't load shows the dashed box. */
  image: z
    .string()
    .nullish()
    .transform((image) => image ?? null),
  /** The screenshot's alt text, and the dashed box's caption. */
  imageAlt: z.string().optional(),
  link: z
    .object({ label: z.string(), href: z.string() })
    .nullish()
    .transform((link) => link ?? null),
});

export const guideSchema = z.object({
  version: z.literal(1),
  title: z.string(),
  summary: z.string(),
  url: z.string(),
  steps: z.array(step).min(1),
  notes: z.array(z.string()).default([]),
});

export type FlightAwareGuide = z.infer<typeof guideSchema>;
export type GuideStep = FlightAwareGuide['steps'][number];

/** guide.json, read and checked: version 1, or it throws (and the fallback shows). */
async function readGuide(): Promise<FlightAwareGuide> {
  const response = await fetch(GUIDE_URL, { credentials: 'omit' });
  if (!response.ok) {
    throw new Error(`The guide answered ${String(response.status)}.`);
  }
  return guideSchema.parse(await response.json());
}

/** The guide, read once for the page's life (an error is tried again on reconnecting). */
export const flightAwareGuide = () =>
  queryOptions({
    queryKey: ['flightaware-guide'],
    queryFn: readGuide,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  });

/**
 * Where to get the iPhone app: a Preview Server's App Store button, and the
 * setup's "Install Deplane". No country in it, so it opens the visitor's own store.
 */
export const APP_STORE: { label: string; href: string } = {
  label: 'Get Deplane on the App Store',
  href: 'https://apps.apple.com/app/deplane/id6843504940',
};

/** What the app does on a Preview Server: no pairing, it opens there by itself. */
export const OPENS_BY_ITSELF = 'Deplane opens on this demo by itself the first time you launch it.';

/** A Preview Server's "Run your own" button: how to run a server of your own. Null: not written yet. */
export const RUN_YOUR_OWN: { label: string; href: string | null } = {
  label: 'Run Your Own',
  href: null,
};
