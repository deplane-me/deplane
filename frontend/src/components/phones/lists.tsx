import { useQuery } from '@tanstack/react-query';

import { pairedDevices } from '@/api/pairing.ts';
import { Button } from '@/components/board/button.tsx';
import { DeviceRow } from '@/components/board/device-row.tsx';
import { EmptyState } from '@/components/board/empty-state.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { ToneDot } from '@/components/board/tone-dot.tsx';
import { useNow } from '@/live/hooks.ts';
import * as phones from '@/model/phones.ts';

import { type RevokeQuestion, useRevoke } from './revoke.tsx';

// Phones' lists: the paired phones, each with when it was last seen, and
// the API keys that aren't phones (the CLI's, scripts', the Mac app's),
// apart, so they never count as phones (model/phones.ts decides). Unpair
// and Revoke ask first; either revokes the key.

interface Device {
  keyId: string;
  name: string;
  createdAt: string;
  lastUsedAt?: string | null;
  current: boolean;
  paired: boolean;
}
type Ask = (question: RevokeQuestion) => void;

function Asking({ error }: { error: Error | null }) {
  return <p className="m-0 px-lg py-md text-dim">{error?.message ?? 'Asking…'}</p>;
}

function PhoneRow({ phone, now, ask }: { phone: Device; now: Date; ask: Ask }) {
  const name = phones.phoneName(phone);
  const seen = phones.seenStatus(phone.lastUsedAt, now);
  return (
    <DeviceRow
      icon="phones"
      name={name}
      detail={phones.madeText(phone.createdAt, true)}
      status={
        <span className="flex items-center gap-1.5 text-note text-dim">
          <ToneDot tone={seen.tone} />
          {seen.text}
        </span>
      }
      action={
        <Button
          small
          variant="destructive"
          aria-label={`Unpair ${name}`}
          onClick={() => {
            ask({
              keyId: phone.keyId,
              title: `Unpair ${name}?`,
              sentence:
                'Its key stops working at once: no more updates or pushes for it. It can pair again with a new code.',
              confirm: 'Unpair',
            });
          }}
        >
          Unpair
        </Button>
      }
    />
  );
}

function KeyRow({ apiKey, now, ask }: { apiKey: Device; now: Date; ask: Ask }) {
  const name = phones.keyName(apiKey);
  return (
    <DeviceRow
      name={name}
      detail={`key ${apiKey.keyId.slice(0, 8)} · ${phones.madeText(apiKey.createdAt, false)}`}
      mono
      status={<span className="text-note text-dim">{phones.usedText(apiKey.lastUsedAt, now)}</span>}
      action={
        <Button
          small
          variant="destructive"
          aria-label={`Revoke ${name}`}
          onClick={() => {
            ask({
              keyId: apiKey.keyId,
              title: `Revoke ${name}?`,
              sentence: 'Whatever uses it gets a 401 from now on. A revoked key can’t be restored.',
              confirm: 'Revoke Key',
            });
          }}
        >
          Revoke
        </Button>
      }
    />
  );
}

/** The paired phones: each one's name, when it paired and was last seen, and Unpair. */
export function PairedPhonesPanel() {
  const devices = useQuery(pairedDevices());
  const now = useNow(30_000);
  const { ask, dialog } = useRevoke();
  const paired = devices.data === undefined ? undefined : phones.pairedPhones(devices.data);
  return (
    <Panel eyebrow="Paired phones" rows>
      {paired === undefined ? (
        <Asking error={devices.error} />
      ) : paired.length === 0 ? (
        <EmptyState icon="phones">No phone is paired. Make a pairing link to pair one.</EmptyState>
      ) : (
        paired.map((phone) => <PhoneRow key={phone.keyId} phone={phone} now={now} ask={ask} />)
      )}
      {dialog}
    </Panel>
  );
}

/** The keys that aren't phones: their name, id, last use, and Revoke. */
export function ApiKeysPanel() {
  const devices = useQuery(pairedDevices());
  const now = useNow(30_000);
  const { ask, dialog } = useRevoke();
  const keys = devices.data === undefined ? undefined : phones.apiKeys(devices.data);
  return (
    <Panel eyebrow="API keys · not phones" detail="The CLI’s, scripts’, the Mac app’s" rows>
      {keys === undefined ? (
        <Asking error={devices.error} />
      ) : keys.length === 0 ? (
        <p className="m-0 px-lg py-md text-dim">
          None. Make one with <code className="font-mono text-time">cli api-keys create</code>.
        </p>
      ) : (
        keys.map((key) => <KeyRow key={key.keyId} apiKey={key} now={now} ask={ask} />)
      )}
      {dialog}
    </Panel>
  );
}
