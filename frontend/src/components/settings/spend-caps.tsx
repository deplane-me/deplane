import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { setSpendCaps, spendCaps } from '@/api/settings.ts';
import { SettingsGroup } from '@/components/board/settings-group.tsx';
import { TextField } from '@/components/board/text-field.tsx';
import { type CapName, type CapsText, capsChange, capsText, checkCaps } from '@/model/settings.ts';

// Settings' Spend caps group: what flight data may cost, whichever provider
// it comes from. Each cap is saved when it's left if the three make sense
// together (model/settings.ts checks them, the server again). The server
// keeps them over its environment's (backend/src/providers/settings/); with
// OPEN_ACCESS on, anyone who can reach it can change them.

const CAPS: { name: CapName; label: string }[] = [
  { name: 'hourly', label: 'Hourly cap' },
  { name: 'daily', label: 'Daily cap' },
  { name: 'monthly', label: 'Monthly cap' },
];

type Saved = Parameters<typeof capsText>[0];
type Say = (state: string) => void;

/** Saving the caps that changed, saying how it went. */
function useSaveCaps(saved: Saved, say: Say) {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: setSpendCaps,
    onMutate: () => {
      say('Saving…');
    },
    onSuccess: async () => {
      say('Saved.');
      await client.invalidateQueries({ queryKey: spendCaps().queryKey });
    },
    onError: (error) => {
      say(error.message);
    },
  });
  return (text: CapsText) => {
    const after = checkCaps(text);
    const before = checkCaps(capsText(saved));
    if (!after.ok || !before.ok) {
      return;
    }
    const change = capsChange(before.caps, after.caps);
    if (Object.keys(change).length > 0) {
      save.mutate(change);
    }
  };
}

/** The three caps, each saved when it's left (blur or Enter). */
function CapFields({ saved, say }: { saved: Saved; say: Say }) {
  const [text, setText] = useState<CapsText>(() => capsText(saved));
  const [touched, setTouched] = useState(false);
  const save = useSaveCaps(saved, say);
  const checked = checkCaps(text);
  const commit = () => {
    setTouched(true);
    save(text);
  };
  return CAPS.map(({ name, label }) => (
    <form
      key={name}
      onSubmit={(event) => {
        event.preventDefault();
        commit();
      }}
    >
      <TextField
        id={`cap-${name}`}
        label={label}
        prefix="$"
        mono
        inputMode="decimal"
        autoComplete="off"
        value={text[name]}
        onValueChange={(value) => {
          setText((before) => ({ ...before, [name]: value }));
        }}
        onBlur={commit}
        error={touched && !checked.ok ? checked.errors[name] : undefined}
      />
    </form>
  ));
}

/** Spend caps: the hourly, daily and monthly caps, from the server, saved as they're changed. */
export function SpendCapsGroup() {
  const caps = useQuery(spendCaps());
  const [state, setState] = useState<string | null>(null);
  const data = caps.data;
  return (
    <SettingsGroup
      title="Spend caps"
      footer={
        <>
          What flight data may cost, in US dollars; 0 turns the daily or hourly cap off. Polls stop
          at a cap and pick up again when it resets.
          {state === null ? null : <output className="ml-1 text-text">{state}</output>}
        </>
      }
    >
      {data === undefined ? (
        <p className="m-0 px-lg py-md text-dim">{caps.error?.message ?? 'Asking…'}</p>
      ) : (
        <CapFields
          key={[data.monthlyCapUsd, data.dailyCapUsd, data.hourlyCapUsd].join('/')}
          saved={data}
          say={setState}
        />
      )}
    </SettingsGroup>
  );
}
