import type { PairedDevice } from './devices.service.js';

// Which keys are phones, as the web UI's model/phones.ts and the Mac app's
// PairedPhones count them: one a pairing code made, or one named as a pairing
// names a phone's ("phone", "phone: Dale’s iPhone"), docs/development.md's way to key a
// phone by hand with `cli api-keys create --name phone`. Never the Mac app's
// own key, nor a browser's that signed in to the web UI with a code
// ("browser: Web browser (Firefox)", code.ts's pairedKeyName).

/** The Mac app's own key's name: not a phone. */
const MAC_APP_KEY = 'mac-app';

/** A key named as a pairing names a phone's. */
const PHONE_NAME = /^phone(?::|$)/u;

/** A key a browser got by signing in with a pairing code. */
const BROWSER_NAME = /^browser(?::|$)/u;

/** Whether a key is a phone's. */
export const isPhone = (device: Pick<PairedDevice, 'name' | 'paired'>): boolean => {
  const name = device.name.trim();
  return (
    name !== MAC_APP_KEY && !BROWSER_NAME.test(name) && (device.paired || PHONE_NAME.test(name))
  );
};
