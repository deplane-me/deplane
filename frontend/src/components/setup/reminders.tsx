import { Link } from '@tanstack/react-router';

import { Button } from '@/components/board/button.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { buttonVariants } from '@/components/ui/button.tsx';
import { keyPrompt } from '@/model/setup-copy.ts';
import type { SetupStatus } from '@/model/setup.ts';

import { APP_STORE, OPENS_BY_ITSELF, RUN_YOUR_OWN } from './guide.ts';
import { KeyLink } from './key-link.tsx';
import { Reminder } from './reminder.tsx';

/** Set up once, then the last phone unpaired: one line, and the button to pair one. */
export function PhoneReminder({ status }: { status: SetupStatus }) {
  const flights = `${String(status.liveFlights)} flight${status.liveFlights === 1 ? '' : 's'}`;
  return (
    <Reminder
      title="No phone is paired"
      actions={
        <Link to="/phones" className={buttonVariants({ variant: 'prominent' })}>
          Pair a Phone
        </Link>
      }
    >
      The server keeps polling your {flights}, but alerts and Live Activities have nowhere to go.
    </Reminder>
  );
}

/**
 * With no FlightAware key: what's missing in a line (model/setup-copy.ts's
 * keyPrompt, the Mac app's words too), and Add a Key, which goes to
 * Settings › FlightAware, where the field and how to get a key are.
 */
export function KeyReminder({ status }: { status: SetupStatus }) {
  const { title, text } = keyPrompt(status);
  return (
    <Reminder
      icon="flights"
      title={title}
      actions={<KeyLink className={buttonVariants({ variant: 'prominent' })}>Add a Key</KeyLink>}
    >
      {text}
    </Reminder>
  );
}

/** "Run Your Own": the guide's link, none until there is one (guide.ts). */
function RunYourOwn() {
  return RUN_YOUR_OWN.href === null ? null : (
    <Button href={RUN_YOUR_OWN.href}>{RUN_YOUR_OWN.label}</Button>
  );
}

/** The App Store button (guide.ts: a placeholder until there's a listing). */
function AppStoreButton({ prominent = false }: { prominent?: boolean }) {
  return (
    <Button variant={prominent ? 'prominent' : 'bordered'} href={APP_STORE.href}>
      {APP_STORE.label}
    </Button>
  );
}

/**
 * A Preview Server's invitation: get the app, which opens on this demo by
 * itself, or run a server of your own. No pairing link: a Preview Server
 * refuses createPairing, and the app needs none here (there's no link that
 * adds a server without a code, so no Open in Deplane either).
 */
export function TryItOnIPhone() {
  return (
    <Reminder
      title="Try it on your iPhone"
      actions={
        <>
          <RunYourOwn />
          <AppStoreButton prominent />
        </>
      }
    >
      {OPENS_BY_ITSELF}
    </Reminder>
  );
}

/** A Preview Server's Phones page: the same, on a panel, in place of making a pairing link. */
export function GetTheAppPanel() {
  return (
    <Panel eyebrow="Try it on your iPhone">
      <p className="m-0 text-dim">{OPENS_BY_ITSELF}</p>
      <div className="flex flex-wrap gap-sm">
        <AppStoreButton />
      </div>
    </Panel>
  );
}
