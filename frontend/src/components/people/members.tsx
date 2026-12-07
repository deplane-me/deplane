import { useQuery } from '@tanstack/react-query';

import { type Person, people, removeUser } from '@/api/people.ts';
import { Button } from '@/components/board/button.tsx';
import { DeviceRow } from '@/components/board/device-row.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { StatusTag } from '@/components/board/status-tag.tsx';
import { personDetail } from '@/model/people.ts';

import { useConfirmed } from './confirm.tsx';

// People's members: the owner first, then each friend as they joined, with
// how many devices each has. A member can be removed, for good, after a
// confirm that says what goes with them; the owner can't be, and a removed
// member stays listed as removed.

/** What removing a member does (backend's removeUser). */
const REMOVE_SENTENCE =
  'Their keys are revoked at once, so their devices can’t sign in again. Their devices are taken off, with their saved and followed flights, and their invites and shares are revoked. This can’t be undone.';

type Ask = ReturnType<typeof useConfirmed>['ask'];

function PersonRow({ person, ask }: { person: Person; ask: Ask }) {
  const removed = person.removedAt !== null;
  return (
    <DeviceRow
      icon="people"
      name={person.name}
      detail={personDetail(person)}
      status={removed ? <StatusTag>Removed</StatusTag> : undefined}
      action={
        removed || person.role === 'OWNER' ? undefined : (
          <Button
            small
            variant="destructive"
            aria-label={`Remove ${person.name}`}
            onClick={() => {
              ask({
                id: person.id,
                title: `Remove ${person.name}?`,
                sentence: REMOVE_SENTENCE,
                confirm: 'Remove',
              });
            }}
          >
            Remove
          </Button>
        )
      }
    />
  );
}

/** Everyone on the server: the owner, the members, the removed. */
export function MembersPanel() {
  const list = useQuery(people());
  const { ask, dialog } = useConfirmed(removeUser);
  return (
    <Panel eyebrow="Members" rows>
      {list.data === undefined ? (
        <p className="m-0 px-lg py-md text-dim">{list.error?.message ?? 'Asking…'}</p>
      ) : (
        list.data.map((person) => <PersonRow key={person.id} person={person} ask={ask} />)
      )}
      {dialog}
    </Panel>
  );
}
