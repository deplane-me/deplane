import { renderSVG } from 'uqr';

import type { CreatedPairing } from './pairing.service.js';

const escape = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

/** 9:41 left, as m:ss. */
function left(expiresAt: Date, now: Date): string {
  const seconds = Math.max(0, Math.round((expiresAt.getTime() - now.getTime()) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * `cli pair --serve`'s page: plain server-rendered HTML with nothing from
 * elsewhere. The QR code is inline SVG; the countdown and "Paired with …"
 * come from the page reloading itself every 2 seconds until it's paired.
 */
export function pairingPage(
  pairing: CreatedPairing,
  state: { now: Date; pairedWith: string | null },
): string {
  const paired = state.pairedWith !== null;
  const body = paired
    ? `<p class="done">Paired with ${escape(state.pairedWith ?? '')}.</p><p>You can close this page.</p>`
    : [
        `<p class="open">On this iPhone? <a href="${escape(pairing.link)}">Open in Deplane</a></p>`,
        `<div class="qr">${renderSVG(pairing.link, { pixelSize: 6 })}</div>`,
        `<p>Scan it with the Deplane app (Settings › Data › Scan pairing code), or with the phone’s Camera. It works once.</p>`,
        `<p>Expires in ${left(pairing.expiresAt, state.now)}.</p>`,
        `<p class="link">${escape(pairing.link)}</p>`,
      ].join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${paired ? '' : '<meta http-equiv="refresh" content="2">'}
<title>Pair a phone · Deplane</title>
<style>
body { font-family: system-ui, sans-serif; max-width: 28rem; margin: 2rem auto; padding: 0 1rem; text-align: center; }
.qr svg { width: 100%; max-width: 20rem; height: auto; }
.open { font-size: 1.25rem; }
.link { font: 0.75rem ui-monospace, monospace; word-break: break-all; color: #666; }
.done { font-size: 1.5rem; }
</style>
</head>
<body>
<h1>Pair a phone</h1>
${body}
</body>
</html>
`;
}
