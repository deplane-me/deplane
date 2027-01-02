import { z } from 'zod';

import { taxiTrack } from './taxi.js';

const JFK = { latitude: 40.6398, longitude: -73.7789 };
const from = new Date('2026-11-27T20:00:00Z');
const after = (minutes: number) => new Date(from.getTime() + minutes * 60_000);
const span = { from, to: after(15) };

describe('a made-up taxi', () => {
  it('has a point every 15 seconds, up to now', () => {
    const track = taxiTrack(JFK, 'out', span, after(5));
    expect(track).toHaveLength(21);
    expect(track[0]).toMatchObject({ ...JFK, at: from, heading: 180 });
    expect(track.at(-1)?.at).toEqual(after(5));
  });

  it('starts at the airport going out, and ends there coming in', () => {
    const out = taxiTrack(JFK, 'out', span, after(60));
    const back = taxiTrack(JFK, 'in', span, after(60));
    expect(out).toHaveLength(61);
    expect(back.at(-1)?.latitude).toBeCloseTo(JFK.latitude, 6);
    expect(back.at(-1)?.longitude).toBeCloseTo(JFK.longitude, 6);
    const { latitude, longitude } = z
      .object({ latitude: z.number(), longitude: z.number() })
      .parse(out.at(-1));
    expect(back[0]?.latitude).toBeCloseTo(latitude, 6);
    expect(back[0]?.longitude).toBeCloseTo(longitude, 6);
  });

  it('has nothing before it moves', () => {
    expect(taxiTrack(JFK, 'out', span, after(-1))).toEqual([]);
  });
});
