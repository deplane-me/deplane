import { createFileRoute } from '@tanstack/react-router';

import { useCanManageServer } from '@/api/viewer.ts';
import { AccessGroup, SignedInGroup } from '@/components/settings/access.tsx';
import { DiagnosticsGroup } from '@/components/settings/diagnostics.tsx';
import { FlightAwareGroup } from '@/components/settings/flightaware.tsx';
import { AppearanceGroup, PeopleGroup, ServerGroup } from '@/components/settings/groups.tsx';
import { NotificationsGroup } from '@/components/settings/notifications.tsx';
import { SpendCapsGroup } from '@/components/settings/spend-caps.tsx';
import { useSetupView } from '@/components/setup/use-setup.ts';

// Settings: the FlightAware key and the spend caps (saved as they're
// changed), where pushes go (read-only: the server's environment sets it),
// this browser's theme, who can get in, the people on it, and what the
// server runs as. A Preview Server has no settings to change: only this
// browser's theme. Nor has a member (a friend the owner invited, who manages
// nothing, api/viewer.ts): the theme, and who they're signed in as.
export const Route = createFileRoute('/settings')({
  staticData: { title: 'Settings' },
  component: Settings,
});

function Settings() {
  const previewServer = useSetupView()?.previewServer === true;
  const admin = useCanManageServer();
  if (previewServer || admin === false) {
    return (
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-[22px] pt-sm">
        <AppearanceGroup />
        {previewServer ? null : <SignedInGroup />}
      </div>
    );
  }
  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-[22px] pt-sm">
      <FlightAwareGroup />
      <SpendCapsGroup />
      <NotificationsGroup />
      <AppearanceGroup />
      <AccessGroup />
      <PeopleGroup />
      <ServerGroup />
      <DiagnosticsGroup />
    </div>
  );
}
