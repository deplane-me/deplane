import { createFileRoute } from '@tanstack/react-router';

import { useCanManageServer } from '@/api/viewer.ts';
import { EmptyState } from '@/components/board/empty-state.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { FriendSettingsGroup } from '@/components/people/friend-settings.tsx';
import { InvitePanel } from '@/components/people/invite.tsx';
import { InvitesPanel } from '@/components/people/invites.tsx';
import { MembersPanel } from '@/components/people/members.tsx';

// People (the owner's; docs/api.md, "Users" and "Invites"): invite a
// friend, who gets an account and flights of their own here; the invites
// and flight shares, with who joined from each; the members, each with
// Remove; and the friends' settings. Live: the server's invite.* and user.*
// events publish `phones` (api/people.ts). Where this browser can't manage
// the server (a member, a Preview Server: api/viewer.ts) it says so, and
// asks nothing.
export const Route = createFileRoute('/people')({
  staticData: { title: 'People' },
  component: People,
});

function People() {
  const admin = useCanManageServer();
  if (admin !== true) {
    return admin === false ? (
      <Panel>
        <EmptyState icon="people">Only this server’s admin sees who’s on it.</EmptyState>
      </Panel>
    ) : null;
  }
  return (
    <>
      <InvitePanel />
      <InvitesPanel />
      <MembersPanel />
      <FriendSettingsGroup />
    </>
  );
}
