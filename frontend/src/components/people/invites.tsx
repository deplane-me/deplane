import { useQuery } from '@tanstack/react-query';

import { type Invite, invites, revokeInvite } from '@/api/people.ts';
import { Button } from '@/components/board/button.tsx';
import { DeviceRow } from '@/components/board/device-row.tsx';
import { EmptyState } from '@/components/board/empty-state.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { StatusTag } from '@/components/board/status-tag.tsx';
import { useNow } from '@/live/hooks.ts';
import { inviteState, inviteTitle, redemptionText } from '@/model/people.ts';

import { useConfirmed } from './confirm.tsx';

// People's invites and flight shares (the owner's and every member's),
// newest first: what each is for, whether it's still open, and who joined
// from it. An open one can be revoked: a share's followers stop following.

type Ask = ReturnType<typeof useConfirmed>['ask'];

function InviteRow({ invite, now, ask }: { invite: Invite; now: Date; ask: Ask }) {
  const title = inviteTitle(invite);
  const state = inviteState(invite, now);
  const joined = invite.redemptions.map((each) => redemptionText(each)).join(' · ');
  return (
    <DeviceRow
      name={title}
      detail={joined === '' ? 'No one yet' : joined}
      status={<StatusTag tone={state.tone}>{state.text}</StatusTag>}
      action={
        invite.open ? (
          <Button
            small
            variant="destructive"
            aria-label={`Revoke ${title}`}
            onClick={() => {
              ask({
                id: invite.id,
                title: `Revoke ${invite.kind === 'INVITE' ? 'this invite' : 'this share'}?`,
                sentence:
                  invite.kind === 'INVITE'
                    ? 'Its link stops working at once. Anyone who already joined stays.'
                    : 'Its link stops working at once, and whoever follows the flight from it stops following.',
                confirm: 'Revoke',
              });
            }}
          >
            Revoke
          </Button>
        ) : undefined
      }
    />
  );
}

/** Every invite and flight share, with who joined from each, and Revoke for the open ones. */
export function InvitesPanel() {
  const list = useQuery(invites());
  const now = useNow(60_000);
  const { ask, dialog } = useConfirmed(revokeInvite);
  const data = list.data;
  return (
    <Panel eyebrow="Invites and shares" rows>
      {data === undefined ? (
        <p className="m-0 px-lg py-md text-dim">{list.error?.message ?? 'Asking…'}</p>
      ) : data.length === 0 ? (
        <EmptyState icon="people">
          No invites yet. A flight a friend shares shows here too.
        </EmptyState>
      ) : (
        data.map((invite) => <InviteRow key={invite.id} invite={invite} now={now} ask={ask} />)
      )}
      {dialog}
    </Panel>
  );
}
