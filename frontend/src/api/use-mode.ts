import { useQuery } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';

import { shownMode } from '@/model/setup.ts';

import type { Mode } from './mode.ts';
import { setupStatus } from './setup.ts';
import { useIsMember } from './viewer.ts';

/**
 * The data source this page asks about: `?mode=` (routes/__root.tsx), else the
 * setup's (model/setup.ts): preview flights (`preview`) while there's no key
 * and nothing real saved, or on a Preview Server; live otherwise.
 */
export function useMode(): Mode {
  const asked = useSearch({ strict: false }).mode;
  // A member isn't asked the setup (api/viewer.ts): their flights are live.
  const member = useIsMember();
  const status = useQuery({ ...setupStatus(), enabled: asked === undefined && !member }).data;
  return shownMode(asked, status);
}
