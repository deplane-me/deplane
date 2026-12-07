import { useMutation, useQueryClient } from '@tanstack/react-query';

import { type CreatedInvite, createInvite, invites } from '@/api/people.ts';
import { Button } from '@/components/board/button.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { TextField } from '@/components/board/text-field.tsx';
import { CopyLink, OpenInDeplane, QrCode } from '@/components/pairing.tsx';
import { useOnPhone } from '@/lib/use-on-phone.ts';

// People's "Invite a friend": an invite (createInvite) is a pairing link
// with an invite marker, so it's shown as pairing's are (components/
// pairing.tsx, frontend/DESIGN.md "Signing in"): the QR code of `link` and
// Open in Deplane, first on a phone; and `shareUrl`, deplane.me/join's page
// for it, to send, with Copy Link. Neither holds a key.

/** What an invite gives, and for how long. */
const INVITE_NOTE =
  'Your friend gets their own account and flights on this server. The link works once, for 7 days.';

/**
 * An invite just made: the link to send (`shareUrl`) with Copy Link, the QR
 * code of the app's `link` for a phone beside you, and Open in Deplane.
 */
export function InviteLink({
  invite,
  phone,
}: {
  invite: Pick<CreatedInvite, 'link' | 'shareUrl'>;
  phone: boolean;
}) {
  return (
    <div className="flex flex-col items-center gap-sm px-lg py-lg">
      {phone ? (
        <OpenInDeplane
          link={invite.link}
          phone
          hint="Is it your friend’s iPhone? Tap to join."
          className="pb-sm"
        />
      ) : null}
      <QrCode text={invite.link} title="Invite QR code" />
      <p className="m-0 text-center text-note text-dim">
        Send this link, or scan the code with your friend’s iPhone.
      </p>
      <output className="max-w-full rounded-row bg-field px-md py-sm font-mono text-time break-all">
        {invite.shareUrl}
      </output>
      <div className="flex flex-wrap justify-center gap-sm">
        <CopyLink link={invite.shareUrl} />
        {phone ? null : <OpenInDeplane link={invite.link} phone={false} />}
      </div>
    </div>
  );
}

/** Invite a friend: an optional name, Make an Invite Link, then the link and its QR code. */
export function InvitePanel() {
  const client = useQueryClient();
  const phone = useOnPhone();
  const make = useMutation({
    mutationFn: createInvite,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: invites().queryKey });
    },
  });
  return (
    <Panel eyebrow="Invite a friend" detail={INVITE_NOTE} rows>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const name = new FormData(event.currentTarget).get('name');
          make.mutate(typeof name === 'string' ? name : '');
        }}
      >
        <TextField
          id="invite-name"
          name="name"
          label="Their name"
          placeholder="Optional"
          autoComplete="off"
          action={
            <Button type="submit" disabled={make.isPending}>
              Make an Invite Link
            </Button>
          }
        />
      </form>
      {make.error === null ? null : (
        <p role="alert" className="m-0 px-lg py-md text-red">
          {make.error.message}
        </p>
      )}
      {make.data === undefined ? null : (
        <InviteLink key={make.data.id} invite={make.data} phone={phone} />
      )}
    </Panel>
  );
}
