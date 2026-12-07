import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { pushSettings, sendTestNotifications } from '@/api/settings.ts';
import { Button } from '@/components/board/button.tsx';
import { KeyValueRow } from '@/components/board/key-value-row.tsx';
import { SettingsGroup } from '@/components/board/settings-group.tsx';
import { ToneDot } from '@/components/board/tone-dot.tsx';
import {
  notificationsView,
  type PushSettings,
  TEST_COOLDOWN_MS,
  testAbout,
  testBlock,
  testResultLine,
} from '@/model/notifications.ts';
import { valueOrDash } from '@/model/text.ts';

// Settings' Notifications group: where this server's pushes go, read-only,
// and Send a Test, which sends the test alert to every phone the server
// notifies the way its pushes go (sendTestNotifications). The server's
// environment sets where they go (PUSH, PUSH_RELAY_URL, the APNS_
// settings); the App Store app only takes pushes through Deplane's own relay
// (docs/DESIGN.md, "Pushes").

const ENVIRONMENT =
  'Set by the server’s environment: with nothing set, our relay. PUSH=off turns pushes off, PUSH_RELAY_URL names a relay of your own, and APNS_KEY, APNS_KEY_ID and APNS_TEAM_ID send with a key of your own.';

/** Whether a test went in the last TEST_COOLDOWN_MS, and starting that wait: the relay limits its tests. */
function useCooldown(): [boolean, () => void] {
  const [cooling, setCooling] = useState(false);
  useEffect(() => {
    const timer = cooling
      ? setTimeout(() => {
          setCooling(false);
        }, TEST_COOLDOWN_MS)
      : null;
    return () => {
      if (timer !== null) {
        clearTimeout(timer);
      }
    };
  }, [cooling]);
  return [
    cooling,
    () => {
      setCooling(true);
    },
  ];
}

/** Send a Test, why it can't go, and how the last one went. */
function TestRow({ settings }: { settings: PushSettings }) {
  const test = useMutation({ mutationFn: sendTestNotifications });
  const [cooling, coolDown] = useCooldown();
  const block = testBlock(settings);
  const line =
    test.data === undefined
      ? test.error === null
        ? null
        : { tone: 'broken' as const, text: test.error.message }
      : testResultLine(test.data);
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-md gap-y-1 px-lg py-md">
        <span className="flex-1 text-dim">{block ?? testAbout(settings.notifiableDevices)}</span>
        <Button
          type="button"
          small
          disabled={block !== null || test.isPending || cooling}
          onClick={() => {
            coolDown();
            test.mutate();
          }}
        >
          {test.isPending ? 'Sending…' : 'Send a Test'}
        </Button>
      </div>
      {line === null ? null : (
        <output className="flex flex-wrap items-center gap-sm px-lg py-2.5 text-note">
          <ToneDot tone={line.tone} />
          <span className="flex-1">{line.text}</span>
        </output>
      )}
    </>
  );
}

/** Where pushes go, whose it is, the relay's state now, and Send a Test. */
export function NotificationsGroup() {
  const data = useQuery(pushSettings()).data;
  const view = data === undefined ? undefined : notificationsView(data);
  return (
    <SettingsGroup
      title="Notifications"
      footer={
        view === undefined ? (
          ENVIRONMENT
        ) : (
          <>
            {view.about} {ENVIRONMENT}
          </>
        )
      }
    >
      <div className="flex flex-wrap items-center gap-x-md gap-y-1 px-lg py-md">
        <span className="flex-1">{valueOrDash(view?.title)}</span>
        {view?.url === null || view?.url === undefined ? null : (
          <span className="font-mono text-time break-all text-dim">{view.url}</span>
        )}
      </div>
      {data === undefined || data.mode === 'OFF' ? null : (
        <KeyValueRow label="App" mono>
          {data.topic}
        </KeyValueRow>
      )}
      {view?.status === null || view?.status === undefined ? null : (
        <div className="flex flex-wrap items-center gap-x-md gap-y-1 px-lg py-md">
          <span className="flex-1">Relay</span>
          <span className="flex items-center gap-2 text-right text-dim">
            <ToneDot tone={view.status.tone} />
            {view.status.text}
          </span>
        </div>
      )}
      {data === undefined ? null : <TestRow settings={data} />}
    </SettingsGroup>
  );
}
