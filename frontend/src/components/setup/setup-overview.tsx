import type { ReactNode } from 'react';

import { setupHeadline } from '@/model/setup-copy.ts';
import type { SetupStatus, SetupView } from '@/model/setup.ts';

import { KeyStep } from './key-step.tsx';
import { PhoneStep } from './phone-step.tsx';
import { PhoneReminder, TryItOnIPhone } from './reminders.tsx';
import { SetupPanel } from './setup-steps.tsx';
import { useSetup, useSetupView } from './use-setup.ts';

/** The setup steps: the key, then a phone, under model/setup-copy.ts's headline. */
function Steps({ status, view }: { status: SetupStatus; view: SetupView }) {
  const { title, intro } = setupHeadline(status);
  return (
    <SetupPanel title={title} intro={intro} done={2 - view.stepsLeft}>
      <KeyStep status={status} />
      <PhoneStep status={status} />
    </SetupPanel>
  );
}

/**
 * The Overview as the setup has it (model/setup.ts's lead): the setup
 * steps and the cards whenever there's no key (a fresh server, or Remove
 * Key, when the real flights stay below them); a one-line reminder over the usual
 * Overview once it was set up and lost its phone; a Preview Server's own;
 * else the usual Overview (also while setupStatus isn't read yet).
 */
export function SetupOverview({
  hero,
  cards,
  rest,
}: {
  hero: ReactNode;
  cards: ReactNode;
  rest: ReactNode;
}) {
  const status = useSetup();
  const view = useSetupView();
  if (status === undefined || view === undefined) {
    return (
      <>
        {hero}
        {cards}
        {rest}
      </>
    );
  }
  if (view.lead === 'steps') {
    // A server whose key was removed still has its real flights: they stay below.
    return (
      <>
        <Steps status={status} view={view} />
        {cards}
        {status.liveFlights > 0 ? rest : null}
      </>
    );
  }
  if (view.lead === 'preview-server') {
    return (
      <>
        {hero}
        {cards}
        <TryItOnIPhone />
      </>
    );
  }
  return <Usual status={status} view={view} hero={hero} cards={cards} rest={rest} />;
}

/** The usual Overview, with a phone reminder above it when it was set up and lost its phone. */
function Usual({
  status,
  view,
  hero,
  cards,
  rest,
}: {
  status: SetupStatus;
  view: SetupView;
  hero: ReactNode;
  cards: ReactNode;
  rest: ReactNode;
}) {
  const reminder = view.lead === 'reminder' && !view.phoneDone;
  return (
    <>
      {reminder ? <PhoneReminder status={status} /> : null}
      {/* The hero reaches up under the toolbar; with a reminder above it, it starts below. */}
      {reminder ? (
        <div className="flex flex-col [&>section]:mt-0 [&>section]:pt-16">{hero}</div>
      ) : (
        hero
      )}
      {cards}
      {rest}
    </>
  );
}
