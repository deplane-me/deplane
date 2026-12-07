import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { friendSettings, setFriendSettings } from '@/api/people.ts';
import { SettingsGroup } from '@/components/board/settings-group.tsx';
import { Switch } from '@/components/board/switch.tsx';
import { TextField } from '@/components/board/text-field.tsx';
import type { FriendSettingsInput } from '@/gql/graphql.ts';
import { checkMemberCap, checkShareMaxUses } from '@/model/people.ts';

// People's friends' settings (the owner's): whether members may share their
// flights too, and how many new accounts one flight share may make. Saved
// as they're changed: the switch at once, the number when it's left.

type Say = (state: string) => void;

/** Saving a change, saying how it went. */
function useSave(say: Say) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: setFriendSettings,
    onMutate: () => {
      say('Saving…');
    },
    onSuccess: async () => {
      say('Saved.');
      await client.invalidateQueries({ queryKey: friendSettings().queryKey });
    },
    onError: (error) => {
      say(error.message);
    },
  });
}

/** A member's monthly budget, saved when it's left: empty is an equal share. */
function MemberCap({
  saved,
  save,
}: {
  saved: number | null;
  save: (input: FriendSettingsInput) => void;
}) {
  const [text, setText] = useState(saved === null ? '' : String(saved));
  const [touched, setTouched] = useState(false);
  const checked = checkMemberCap(text);
  const commit = () => {
    setTouched(true);
    if (checked.ok && checked.value !== saved) {
      save({ memberMonthlyCapUsd: checked.value });
    }
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        commit();
      }}
    >
      <TextField
        id="member-monthly-cap"
        label="Monthly budget per member ($)"
        mono
        inputMode="decimal"
        autoComplete="off"
        placeholder="Equal share"
        value={text}
        onValueChange={setText}
        onBlur={commit}
        error={touched && !checked.ok ? checked.error : undefined}
      />
    </form>
  );
}

/** The settings, from what's saved. */
function Fields({
  saved,
  save,
}: {
  saved: { friendsCanShare: boolean; shareMaxUses: number; memberMonthlyCapUsd?: number | null };
  save: (input: FriendSettingsInput) => void;
}) {
  const [share, setShare] = useState(saved.friendsCanShare);
  const [text, setText] = useState(String(saved.shareMaxUses));
  const [touched, setTouched] = useState(false);
  const checked = checkShareMaxUses(text);
  const commit = () => {
    setTouched(true);
    if (checked.ok && checked.value !== saved.shareMaxUses) {
      save({ shareMaxUses: checked.value });
    }
  };
  return (
    <>
      <Switch
        label="Friends can share their flights"
        checked={share}
        onCheckedChange={(next) => {
          setShare(next);
          save({ friendsCanShare: next });
        }}
      />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          commit();
        }}
      >
        <TextField
          id="share-max-uses"
          label="New accounts per flight share"
          mono
          inputMode="numeric"
          autoComplete="off"
          value={text}
          onValueChange={setText}
          onBlur={commit}
          error={touched && !checked.ok ? checked.error : undefined}
        />
      </form>
      <MemberCap saved={saved.memberMonthlyCapUsd ?? null} save={save} />
    </>
  );
}

/** Friends: whether they may share their flights, and how many new phones a share may bring. */
export function FriendSettingsGroup() {
  const settings = useQuery(friendSettings());
  const [state, setState] = useState<string | null>(null);
  const save = useSave(setState);
  const data = settings.data;
  return (
    <SettingsGroup
      title="Friends"
      footer={
        <>
          Anyone a flight share brings in gets an account on this server, as an invited friend does.
          You can always share your own flights. A member’s searches and saves stop at their monthly
          budget; their flights’ polls are the server’s.
          {state === null ? null : <output className="ml-1 text-text">{state}</output>}
        </>
      }
    >
      {data === undefined ? (
        <p className="m-0 px-lg py-md text-dim">{settings.error?.message ?? 'Asking…'}</p>
      ) : (
        <Fields
          key={`${String(data.friendsCanShare)}/${String(data.shareMaxUses)}/${String(data.memberMonthlyCapUsd)}`}
          saved={data}
          save={(input) => {
            save.mutate(input);
          }}
        />
      )}
    </SettingsGroup>
  );
}
