import { useQuery, useQueryClient } from '@tanstack/react-query';

import { signOut, useAuth } from '@/api/auth.ts';
import { serverDetails } from '@/api/settings.ts';
import { useViewerName } from '@/api/viewer.ts';
import { Button } from '@/components/board/button.tsx';
import { KeyValueRow } from '@/components/board/key-value-row.tsx';
import { SettingsGroup } from '@/components/board/settings-group.tsx';
import { ToneDot } from '@/components/board/tone-dot.tsx';

// Settings' Access group: who can get in, and Sign Out while this browser
// keeps a key (frontend/DESIGN.md, "Signing in").

/** Forgets this browser's key, then asks everything again without it: a 401 shows the Sign in page. */
function SignOutRow() {
  const queryClient = useQueryClient();
  return (
    <div className="flex flex-wrap items-center gap-md px-lg py-md">
      <span className="flex-1">Signed in with this browser’s own key</span>
      <Button
        small
        onClick={() => {
          signOut();
          void queryClient.resetQueries();
        }}
      >
        Sign Out
      </Button>
    </div>
  );
}

/**
 * A member's Access (api/viewer.ts): who they're signed in as, and Sign Out
 * while this browser keeps a key. Nothing of the server's: they'd be refused it.
 */
export function SignedInGroup() {
  const name = useViewerName();
  const { key } = useAuth();
  return (
    <SettingsGroup
      title="Access"
      footer="You see your own flights here. This server’s admin manages everything else."
    >
      <KeyValueRow label="Signed in as">{name ?? '—'}</KeyValueRow>
      {key === null ? null : <SignOutRow />}
    </SettingsGroup>
  );
}

/** Who can get in: no sign-in (OPEN_ACCESS on), or a key each, at this address. */
export function AccessGroup() {
  const server = useQuery(serverDetails());
  const open = server.data?.openAccess ?? false;
  const { key } = useAuth();
  return (
    <SettingsGroup
      title="Access"
      footer={
        open
          ? 'Anyone who can reach this address can see and change everything here. Keep it on your own network or VPN.'
          : 'Every browser and phone signs in with a key of its own. Revoke one on the Phones page.'
      }
    >
      <div className="flex flex-wrap items-center gap-x-md gap-y-1 px-lg py-md">
        <ToneDot tone={open ? 'late' : 'ok'} />
        <span className="flex-1">{open ? 'No sign-in' : 'Sign-in needed'}</span>
        <span className="font-mono text-time break-all text-dim">{globalThis.location.origin}</span>
      </div>
      {key === null ? null : <SignOutRow />}
    </SettingsGroup>
  );
}
