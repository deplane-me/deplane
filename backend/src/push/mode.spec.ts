import {
  activityTopicOf,
  appOf,
  isOurRelay,
  OUR_PUSH_RELAY_URL,
  pushModeOf,
  pushRelayUrlOf,
  relayBase,
  topicsOf,
} from './mode.js';

describe('PUSH', () => {
  it('is what it says, or, unset, a key, else a relay', () => {
    expect(pushModeOf({ PUSH: 'off', APNS_KEY: 'k' })).toBe('off');
    expect(pushModeOf({ PUSH: 'off' })).toBe('off');
    expect(pushModeOf({ PUSH: 'relay', APNS_KEY: 'k', PUSH_RELAY_URL: 'http://r' })).toBe('relay');
    expect(pushModeOf({ APNS_KEY: 'k', PUSH_RELAY_URL: 'http://r' })).toBe('apns');
    expect(pushModeOf({ PUSH_RELAY_URL: 'http://r' })).toBe('relay');
    expect(pushModeOf({})).toBe('relay');
  });

  it('goes through Deplane’s own relay when nothing names another', () => {
    expect(pushRelayUrlOf({})).toBe(OUR_PUSH_RELAY_URL);
    expect(pushRelayUrlOf({ PUSH: 'relay' })).toBe(OUR_PUSH_RELAY_URL);
    expect(pushRelayUrlOf({ PUSH_RELAY_URL: 'http://r' })).toBe('http://r');
    expect(pushRelayUrlOf({ PUSH: 'off' })).toBeUndefined();
    expect(pushRelayUrlOf({ APNS_KEY: 'k' })).toBeUndefined();
  });

  it('leaves a Preview Server with nothing set off, as before', () => {
    expect(pushModeOf({ PREVIEW_ONLY: 'on' })).toBe('off');
    expect(pushRelayUrlOf({ PREVIEW_ONLY: 'on' })).toBeUndefined();
    expect(pushModeOf({ PREVIEW_ONLY: 'on', PUSH_RELAY_URL: 'http://r' })).toBe('relay');
    expect(pushModeOf({ PREVIEW_ONLY: 'on', PUSH: 'relay' })).toBe('relay');
    expect(pushModeOf({ PREVIEW_ONLY: 'on', APNS_KEY: 'k' })).toBe('apns');
    expect(pushModeOf({ PREVIEW_ONLY: 'off' })).toBe('relay');
  });

  it('knows Deplane’s own relay by its origin', () => {
    expect(isOurRelay(OUR_PUSH_RELAY_URL)).toBe(true);
    expect(isOurRelay(`${OUR_PUSH_RELAY_URL}/`)).toBe(true);
    expect(OUR_PUSH_RELAY_URL).toBe('https://relay.deplane.me');
    expect(isOurRelay('http://relay.deplane.me')).toBe(false);
    expect(isOurRelay('https://relay.deplane.me.example.com')).toBe(false);
    expect(isOurRelay('https://relay.example.com')).toBe(false);
    expect(isOurRelay('not a url')).toBe(false);
  });

  it('posts to the relay’s own path, without doubling a slash', () => {
    expect(relayBase('https://relay.example.com/')).toBe('https://relay.example.com');
    expect(relayBase('https://example.com/flights//')).toBe('https://example.com/flights');
  });
});

describe('APNS_TOPICS', () => {
  it('is APNS_TOPIC alone when unset or empty', () => {
    expect(topicsOf('me.deplane.app')).toEqual(['me.deplane.app']);
    expect(topicsOf('me.deplane.app', '')).toEqual(['me.deplane.app']);
    expect(topicsOf('me.deplane.app', ' , ,')).toEqual(['me.deplane.app']);
  });

  it('puts APNS_TOPIC first, then each of APNS_TOPICS trimmed, each once', () => {
    expect(
      topicsOf('me.deplane.app', ' me.deplane.app.dev ,me.deplane.app,, me.deplane.app.dev'),
    ).toEqual(['me.deplane.app', 'me.deplane.app.dev']);
  });

  it('gives an app’s Live Activity topic, and the app a topic is for', () => {
    expect(activityTopicOf('me.deplane.app.dev')).toBe('me.deplane.app.dev.push-type.liveactivity');
    expect(appOf('me.deplane.app.dev.push-type.liveactivity')).toBe('me.deplane.app.dev');
    expect(appOf('me.deplane.app')).toBe('me.deplane.app');
  });
});
