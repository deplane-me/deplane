import { queryOptions, useQuery } from '@tanstack/react-query';

import { queryKey } from '@/api/keys.ts';
import { createPairing, type Pairing, pairingStatus } from '@/api/pairing.ts';
import { Button } from '@/components/board/button.tsx';
import { ToneDot } from '@/components/board/tone-dot.tsx';
import { CopyLink, OpenInDeplane, QrCode } from '@/components/pairing.tsx';
import { useOnPhone } from '@/lib/use-on-phone.ts';
import { useSecondsUntil } from '@/live/hooks.ts';

import { APP_STORE } from './guide.ts';

// Pairing a phone in place (the setup's step 2): components/pairing.tsx's QR code with the steps beside
// it, and Open in Deplane (first on a phone). The link is made once and kept
// while it's good (a query, not a mutation, so coming back to the Overview
// shows the same link rather than making another: a key may only have five
// waiting). New Link makes another.

const PAIRING_MS = 9 * 60_000;

const setupPairing = () =>
  queryOptions({
    // Not a topic: phones' changes mustn't make a new code.
    queryKey: queryKey('server', 'live', 'setup-pairing'),
    queryFn: () => createPairing(''),
    staleTime: PAIRING_MS,
    gcTime: PAIRING_MS,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

function Waiting({
  pairing,
  phone,
  onNew,
}: {
  pairing: Pairing;
  phone: boolean;
  onNew: () => void;
}) {
  const status = useQuery(pairingStatus(pairing)).data;
  const seconds = useSecondsUntil(Date.parse(pairing.expiresAt));
  const left = `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;
  if ((status?.redeemedAt ?? null) !== null) {
    return (
      <output className="flex items-center gap-2 font-mono text-[12px] font-semibold">
        <ToneDot tone="ok" />
        Paired with {status?.deviceName ?? 'a phone'}.
      </output>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3 font-mono text-[12px] font-semibold text-dim">
      <span className="flex items-center gap-2">
        <ToneDot tone="neutral" />
        {left === '0:00' ? 'Link expired' : `Waiting for a phone · link expires in ${left}`}
      </span>
      {phone ? null : <OpenInDeplane link={pairing.link} phone={false} />}
      <CopyLink link={pairing.link} />
      <Button small onClick={onNew}>
        New Link
      </Button>
    </div>
  );
}

/**
 * The QR code, how to scan it, and whether a phone has yet. On a phone,
 * Open in Deplane comes first: the web UI is open on the phone to pair.
 */
export function PairInline() {
  const code = useQuery(setupPairing());
  const phone = useOnPhone();
  if (code.data === undefined) {
    return (
      <p role={code.error === null ? undefined : 'alert'} className="m-0 text-dim">
        {code.error?.message ?? 'Making a pairing link…'}
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-6">
      {phone ? (
        <OpenInDeplane link={code.data.link} phone className="w-full items-start text-left" />
      ) : null}
      <div className="w-[180px] flex-none [&_svg]:size-[180px]">
        <QrCode text={code.data.link} />
      </div>
      <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-3.5">
        <ol className="m-0 flex list-decimal flex-col gap-2 pl-[18px] text-dim">
          <li>
            Install{' '}
            <a href={APP_STORE.href} className="font-semibold text-text underline">
              Deplane
            </a>{' '}
            from the App Store on your iPhone.
          </li>
          <li>
            Open <b className="font-semibold text-text">Settings › Servers › Add a Server</b>.
          </li>
          <li>
            {phone
              ? 'Tap Open in Deplane, or scan the QR code from another phone. It shows up here when it’s paired.'
              : 'Point the camera at the QR code. The phone shows up here when it’s paired.'}
          </li>
        </ol>
        <Waiting
          key={code.data.id}
          pairing={code.data}
          phone={phone}
          onNew={() => {
            void code.refetch();
          }}
        />
      </div>
    </div>
  );
}
