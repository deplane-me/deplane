import { type UseMutationResult, useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { flightAwareSettings, type KeyTest, testFlightAwareKey } from '@/api/settings.ts';
import { Button } from '@/components/board/button.tsx';
import { SettingsGroup } from '@/components/board/settings-group.tsx';
import { TextField } from '@/components/board/text-field.tsx';
import { KeyGuide, NoKeyLabel } from '@/components/setup/key-guide.tsx';
import { maskedKey } from '@/model/settings.ts';

import { KeyTestLine, RemoveKey } from './key-parts.tsx';
import { useKeyLinkTarget, useSaveKey } from './use-save-key.ts';

// Settings' FlightAware group (the Settings mock): FlightAware's own key,
// masked, with Test Key (a free call), Save Key and Remove Key
// (key-parts.tsx). The caps, which hold every provider, are their own
// group (spend-caps.tsx). The server keeps the key over its environment's
// (backend/src/providers/settings/); with OPEN_ACCESS on, anyone who can
// reach it can change it. With no key, this is where a key is added: how
// to get one (the website's guide, key-guide.tsx) is under the field, here
// and nowhere else; the Overview's card and the sidebar's link come here.

type Say = (state: string) => void;

/** What Settings knows of the key (flightAwareSettings). */
interface KeySettings {
  keySet: boolean;
  keyHint?: string | null;
  /** SAVED in Settings, or the ENVIRONMENT's AEROAPI_KEY. */
  keySource?: 'SAVED' | 'ENVIRONMENT' | null;
  environmentKeySet: boolean;
}

/** Test Key's call, as useMutation gives it. */
type KeyTestMutation = UseMutationResult<KeyTest, Error, string | null>;

/**
 * Test Key; Save Key once something's typed (the form's submit), else
 * Remove Key for a key saved here (one from the environment can't be
 * removed from here).
 */
function KeyActions({
  draft,
  keyTest,
  saving,
  settings,
  onRemoved,
}: {
  draft: string;
  keyTest: KeyTestMutation;
  saving: boolean;
  settings: KeySettings;
  onRemoved: Say;
}) {
  const typed = draft.trim() !== '';
  return (
    <span className="flex gap-sm">
      <Button
        type="button"
        disabled={keyTest.isPending || (!typed && (settings.keyHint ?? null) === null)}
        onClick={() => {
          keyTest.mutate(typed ? draft : null);
        }}
      >
        Test Key
      </Button>
      {typed ? (
        <Button type="submit" disabled={saving}>
          Save Key
        </Button>
      ) : settings.keySource === 'SAVED' ? (
        <RemoveKey
          environmentKeySet={settings.environmentKeySet}
          onRemoved={(said) => {
            keyTest.reset();
            onRemoved(said);
          }}
        />
      ) : null}
    </span>
  );
}

/** The key: masked; Test Key on what's typed or the one in use; Save Key; Remove Key. */
function KeyField({ id, settings, say }: { id: string; settings: KeySettings; say: Say }) {
  const [draft, setDraft] = useState('');
  const keyTest = useMutation({ mutationFn: testFlightAwareKey });
  const save = useSaveKey(() => {
    setDraft('');
    say('Saved the key.');
    // A key saved is tested at once, on FlightAware's free call: whether it works shows under it.
    keyTest.mutate(null);
  });
  const actions = (
    <KeyActions
      draft={draft}
      keyTest={keyTest}
      saving={save.isPending}
      settings={settings}
      onRemoved={say}
    />
  );
  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(draft);
        }}
      >
        <TextField
          id={id}
          label={settings.keySet ? 'AeroAPI key' : <NoKeyLabel />}
          type="password"
          mono
          autoComplete="off"
          placeholder={maskedKey(settings.keyHint)}
          value={draft}
          onValueChange={(value) => {
            setDraft(value);
            keyTest.reset();
            save.reset();
          }}
          error={save.error?.message}
          action={actions}
        />
      </form>
      <KeyTestLine result={keyTest.data} error={keyTest.error} />
    </>
  );
}

/**
 * FlightAware: its key, from the server, saved when it's changed; with no
 * key, how to get one under it. Reached by `#flightaware` (setup/key-link.tsx),
 * which focuses the key field once it's there.
 */
export function FlightAwareGroup() {
  const settings = useQuery(flightAwareSettings());
  const [state, setState] = useState<string | null>(null);
  const data = settings.data;
  const target = useKeyLinkTarget(data !== undefined);
  return (
    <SettingsGroup
      id={target.group}
      title="FlightAware"
      footer={
        <>
          Live flights come from FlightAware, billed to this key, within the spend caps. Testing the
          key costs nothing.
          {data?.madeUp === true && data.keySet
            ? ' This server still makes up its flights with a key: FLIGHT_PROVIDER=fake, or it runs outside production without AEROAPI_ALLOW_LOCAL=1.'
            : null}
          {data?.keySource === 'ENVIRONMENT'
            ? ' This key is from the server’s environment (AEROAPI_KEY): change it there, or save one here over it.'
            : null}
          {state === null ? null : <output className="ml-1 text-text">{state}</output>}
        </>
      }
    >
      {data === undefined ? (
        <p className="m-0 px-lg py-md text-dim">{settings.error?.message ?? 'Asking…'}</p>
      ) : (
        <>
          <KeyField id={target.field} settings={data} say={setState} />
          {data.keySet ? null : <KeyGuide columns={2} level={3} className="px-lg pt-1 pb-4" />}
        </>
      )}
    </SettingsGroup>
  );
}
