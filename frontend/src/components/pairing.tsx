import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { encode } from 'uqr';

import { createPairing, type Pairing, pairingStatus } from '@/api/pairing.ts';
import { Button } from '@/components/board/button.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { TextField } from '@/components/board/text-field.tsx';
import { useOnPhone } from '@/lib/use-on-phone.ts';
import { cn } from '@/lib/utils.ts';

/** The link as a QR code, drawn here (uqr): nothing leaves the page. */
export function QrCode({ text, title = 'Pairing QR code' }: { text: string; title?: string }) {
  const { data, size } = encode(text, { border: 2 });
  const path = data
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${String(x)} ${String(y)}h1v1h-1z` : '')))
    .join('');
  return (
    <svg
      viewBox={`0 0 ${String(size)} ${String(size)}`}
      className="h-56 w-56 rounded-row bg-white"
      shapeRendering="crispEdges"
    >
      <title>{title}</title>
      <path d={path} fill="black" />
    </svg>
  );
}

const TAP_HINT = 'On this iPhone? Tap to connect.';

/**
 * The pairing link as a button, for the web UI open on the phone itself: a
 * tap opens the Deplane app, which pairs as if it had scanned the QR code.
 * On a phone it's the way in, prominent, with a line saying so; on a
 * computer a small one beside the rest. The link holds a one-time code, no key.
 */
export function OpenInDeplane({
  link,
  phone,
  hint = TAP_HINT,
  className,
}: {
  link: string;
  phone: boolean;
  hint?: string;
  className?: string;
}) {
  if (!phone) {
    return (
      <Button small href={link} className={className}>
        Open in Deplane
      </Button>
    );
  }
  return (
    <div className={cn('flex flex-col items-center gap-sm text-center', className)}>
      <p className="m-0 text-note text-dim">{hint}</p>
      <Button variant="prominent" href={link}>
        Open in Deplane
      </Button>
    </div>
  );
}

/** Copy Link: the pairing link to the clipboard, to send to the phone (Messages, say). */
export function CopyLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      small
      onClick={() => {
        void globalThis.navigator.clipboard.writeText(link).then(() => {
          setCopied(true);
        });
      }}
    >
      {copied ? 'Copied' : 'Copy Link'}
    </Button>
  );
}

/**
 * A pairing link as shown: Open in Deplane and its QR code, a note, and Copy
 * Link. The one-time code is inside the link only: pairing is a scan or a
 * tap, never typing. On a phone the button comes first, then the QR code; on
 * a computer the QR code, with the buttons under it.
 */
export function PairingLink({ link, note, phone }: { link: string; note: string; phone: boolean }) {
  return (
    <div className="flex flex-col items-center gap-sm px-lg py-lg">
      {phone ? <OpenInDeplane link={link} phone className="pb-sm" /> : null}
      <QrCode text={link} />
      <p className="m-0 text-note text-dim">{note}</p>
      <div className="flex flex-wrap justify-center gap-sm">
        {phone ? null : <OpenInDeplane link={link} phone={false} />}
        <CopyLink link={link} />
      </div>
    </div>
  );
}

/** m:ss until `iso`, ticking every second. */
function useCountdown(iso: string): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  const seconds = Math.max(0, Math.round((Date.parse(iso) - now) / 1000));
  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;
}

function Shown({ pairing }: { pairing: Pairing }) {
  const status = useQuery(pairingStatus(pairing));
  const left = useCountdown(pairing.expiresAt);
  const phone = useOnPhone();
  if ((status.data?.redeemedAt ?? null) !== null) {
    return (
      <output className="px-lg py-md">Paired with {status.data?.deviceName ?? 'a phone'}.</output>
    );
  }
  return (
    <PairingLink
      link={pairing.link}
      note={left === '0:00' ? 'Expired: make another.' : `Expires in ${left}. It works once.`}
      phone={phone}
    />
  );
}

/**
 * A one-time pairing link for a phone (createPairing): Open in Deplane and
 * its QR code, until a phone redeems it for its own key or it expires. A
 * member's (`own`) is for another device of their own: it gets their flights.
 */
export function PairPanel({ own = false }: { own?: boolean }) {
  const make = useMutation({ mutationFn: createPairing });
  return (
    <Panel
      eyebrow={own ? 'Pair another phone of yours' : 'Pair a phone'}
      detail={
        own
          ? 'A link the Deplane app opens, or scans as a QR code, once within 10 minutes: it gets your flights, with a key of its own.'
          : 'A link the Deplane app opens, or scans as a QR code, once within 10 minutes, for its own key.'
      }
      rows
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const name = new FormData(event.currentTarget).get('name');
          make.mutate(typeof name === 'string' ? name : '');
        }}
      >
        <TextField
          id="pairing-name"
          name="name"
          label="Device name"
          placeholder="Optional"
          action={
            <Button type="submit" disabled={make.isPending}>
              Make a Pairing Link
            </Button>
          }
        />
      </form>
      {make.error === null ? null : (
        <p role="alert" className="m-0 px-lg py-md text-red">
          {make.error.message}
        </p>
      )}
      {make.data === undefined ? null : <Shown key={make.data.id} pairing={make.data} />}
    </Panel>
  );
}
