import {
  notificationsView,
  OFF,
  OURS,
  type PushSettings,
  testAbout,
  testBlock,
  testResultLine,
  YOURS,
} from './notifications.ts';

const relay = (fields: Partial<NonNullable<PushSettings['relay']>> = {}) => ({
  reachable: true,
  servesTopic: true,
  topics: ['me.deplane.app'],
  version: '7-abc1234',
  error: null,
  ...fields,
});

const settings = (fields: Partial<PushSettings> = {}): PushSettings => ({
  mode: 'RELAY',
  topic: 'me.deplane.app',
  relayUrl: 'https://relay.deplane.me',
  ours: true,
  relay: relay(),
  notifiableDevices: 1,
  ...fields,
});

describe('the Notifications card', () => {
  it('says ours is ours, and that it keeps nothing', () => {
    expect(notificationsView(settings())).toEqual({
      title: 'Deplane push relay (ours)',
      url: 'https://relay.deplane.me',
      about: OURS,
      status: { tone: 'ok', text: 'Reachable · 7-abc1234' },
    });
  });

  it('says a relay or key of your own is for an app you sign yourself', () => {
    const yours = settings({ ours: false, relayUrl: 'https://relay.example.com' });
    expect(notificationsView(yours)).toMatchObject({ title: 'Your own relay', about: YOURS });
    expect(
      notificationsView(settings({ mode: 'APNS', relayUrl: null, ours: false, relay: null })),
    ).toEqual({ title: 'Your own APNs key', url: null, about: YOURS, status: null });
    expect(
      notificationsView(settings({ mode: 'OFF', relayUrl: null, ours: false, relay: null })),
    ).toEqual({ title: 'Off', url: null, about: OFF, status: null });
  });

  it('says what’s wrong with the relay', () => {
    const status = (fields: Partial<NonNullable<PushSettings['relay']>>) =>
      notificationsView(settings({ relay: relay(fields) })).status;
    expect(status({ reachable: false, error: 'connect ECONNREFUSED' })).toEqual({
      tone: 'broken',
      text: 'Not reachable (connect ECONNREFUSED)',
    });
    expect(status({ reachable: false })).toEqual({ tone: 'broken', text: 'Not reachable' });
    expect(status({ servesTopic: false })).toEqual({
      tone: 'late',
      text: 'Doesn’t serve me.deplane.app',
    });
    expect(status({ version: null })).toEqual({ tone: 'ok', text: 'Reachable' });
    expect(notificationsView(settings({ relay: null })).status).toBeNull();
  });
});

describe('Send a Test', () => {
  it('goes when pushes go somewhere that answers and a phone has notifications on', () => {
    expect(testBlock(settings())).toBeNull();
    expect(testBlock(settings({ mode: 'APNS', relay: null }))).toBeNull();
    expect(testAbout(1)).toBe('Sends a test notification to 1 phone.');
    expect(testAbout(3)).toBe('Sends a test notification to 3 phones.');
  });

  it('says why it can’t go: pushes off, the relay not answering, no phones', () => {
    expect(testBlock(settings({ mode: 'OFF', relay: null }))).toBe('Pushes are off.');
    expect(testBlock(settings({ relay: relay({ reachable: false }) }))).toBe(
      'The relay isn’t reachable.',
    );
    expect(testBlock(settings({ relay: null }))).toBe('The relay isn’t reachable.');
    expect(testBlock(settings({ notifiableDevices: 0 }))).toBe('No phones with notifications on.');
  });

  it('says how each phone’s went, in one line', () => {
    const iphone = { name: 'Dale’s iPhone', sent: true, reason: null };
    const ipad = { name: 'Dale’s iPad', sent: false, reason: 'BadDeviceToken' };
    expect(testResultLine([iphone])).toEqual({ tone: 'ok', text: 'Sent to Dale’s iPhone' });
    expect(testResultLine([ipad])).toEqual({ tone: 'broken', text: 'Dale’s iPad: BadDeviceToken' });
    expect(testResultLine([iphone, ipad])).toEqual({
      tone: 'late',
      text: 'Sent to Dale’s iPhone · Dale’s iPad: BadDeviceToken',
    });
    expect(testResultLine([{ name: null, sent: true, reason: null }]).text).toBe(
      'Sent to Unnamed phone',
    );
    expect(testResultLine([])).toEqual({ tone: 'late', text: 'No phones to send to.' });
  });
});
