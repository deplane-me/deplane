import { refreshDue, refreshPayload } from './refresh.js';

const at = (clock: string) => new Date(`2026-11-27T${clock}:00Z`);

describe('refreshes', () => {
  it('wake the app with nothing to show: content-available, the kind and the flight', () => {
    expect(refreshPayload('UAL2012-KEWR-2026-11-27')).toEqual({
      aps: { 'content-available': 1 },
      kind: 'refresh',
      flight: 'UAL2012-KEWR-2026-11-27',
    });
  });

  it('go now, or 10 minutes after the last one sent', () => {
    expect(refreshDue(at('20:00'), null)).toEqual(at('20:00'));
    expect(refreshDue(at('20:00'), at('19:50'))).toEqual(at('20:00'));
    expect(refreshDue(at('20:00'), at('19:45'))).toEqual(at('20:00'));
    expect(refreshDue(at('20:00'), at('19:53'))).toEqual(at('20:03'));
  });
});
