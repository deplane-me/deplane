// What a colour means: the only colours that mean anything (frontend/DESIGN.md).
// ok on time, up, connected · late late, look at this, a cap near · broken
// crashed, failed, cancelled · air in the air · neutral nothing to say.

export type Tone = 'ok' | 'late' | 'broken' | 'air' | 'neutral';

/** A tone's dot, bar or fill. */
export const toneFill: Record<Tone, string> = {
  ok: 'bg-green',
  late: 'bg-amber',
  broken: 'bg-red',
  air: 'bg-sky',
  neutral: 'bg-faint',
};

/** A word or a value in the tone: dim for neutral (faint is never text). */
export const toneInk: Record<Tone, string> = {
  ok: 'text-green',
  late: 'text-amber',
  broken: 'text-red',
  air: 'text-sky',
  neutral: 'text-dim',
};

/** The verdict dot's halo (4px) and the Live pill's (3px): ok, late and broken only. */
export const toneHalo: Record<Tone, string> = {
  ok: 'shadow-[0_0_0_4px_var(--color-halo-ok)]',
  late: 'shadow-[0_0_0_4px_var(--color-halo-late)]',
  broken: 'shadow-[0_0_0_4px_var(--color-halo-broken)]',
  air: '',
  neutral: '',
};
export const toneHaloSmall: Record<Tone, string> = {
  ok: 'shadow-[0_0_0_3px_var(--color-halo-ok)]',
  late: 'shadow-[0_0_0_3px_var(--color-halo-late)]',
  broken: 'shadow-[0_0_0_3px_var(--color-halo-broken)]',
  air: '',
  neutral: '',
};

/** A cap's share as a tone: ok under 80%, late from 80%, broken once reached, neutral with no cap. */
export function capTone(used: number, cap?: number): Tone {
  if (cap === undefined || cap <= 0) {
    return 'neutral';
  }
  const share = used / cap;
  if (share >= 1) {
    return 'broken';
  }
  return share >= 0.8 ? 'late' : 'ok';
}
