import type { ReactNode } from 'react';

import { SETUP_HEADLINE } from '@/model/setup-copy.ts';
import type { SetupStatus, SetupView } from '@/model/setup.ts';

import { KeyStep } from './key-step.tsx';
import { PhoneStep } from './phone-step.tsx';
import { KeyReminder, PhoneReminder, TryItOnIPhone } from './reminders.tsx';
import { SetupPanel } from './setup-steps.tsx';
import { useSetup, useSetupView } from './use-setup.ts';

/** The setup steps once the key is in: the key (done), then a phone. */
function Steps({ status }: { status: SetupStatus }) {
  return (
    <SetupPanel title={SETUP_HEADLINE.title} intro={SETUP_HEADLINE.intro} done={1}>
      <KeyStep />
      <PhoneStep status={status} />
    </SetupPanel>
  );
}

/**
 * The Overview as the setup has it (model/setup.ts's lead): with no key (a
 * fresh server, or Remove Key), a card to add one above the usual Overview,
 * its button to Settings › FlightAware, where the field and the guide are;
 * the phone's step and the cards once the key is in and nothing's paired; a
 * one-line reminder over the usual Overview once it was set up and lost its
 * phone; a Preview Server's own; else the usual Overview (also while
 * setupStatus isn't read yet).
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
    return (
      <>
        <Steps status={status} />
        {cards}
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

/** What's above the usual Overview: the key's card with no key, a phone reminder once it lost its phone. */
function above(status: SetupStatus, view: SetupView): ReactNode {
  if (view.lead === 'key') {
    return <KeyReminder status={status} />;
  }
  return view.lead === 'reminder' && !view.phoneDone ? <PhoneReminder status={status} /> : null;
}

/** The usual Overview, with a card above it while a step is undone (above). */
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
  const card = above(status, view);
  return (
    <>
      {card}
      {/* The hero reaches up under the toolbar; with a card above it, it starts below. */}
      {card === null ? (
        hero
      ) : (
        <div className="flex flex-col [&>section]:mt-0 [&>section]:pt-16">{hero}</div>
      )}
      {cards}
      {rest}
    </>
  );
}
