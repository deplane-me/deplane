import type { Tone } from '@/components/board/tone.ts';

// People's words (routes/people.tsx): an invite's or a flight share's name
// and state, who joined from it, a member's line, and the friends' settings'
// limit checked as it's typed.

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

/** "Nov 3", or "" for what isn't a date. */
const dayOf = (iso: string): string => {
  const at = Date.parse(iso);
  return Number.isNaN(at) ? '' : DAY.format(at);
};

export interface InviteLike {
  kind: 'INVITE' | 'SHARE';
  name?: string | null;
  flightId?: string | null;
  createdBy: { name: string };
  expiresAt: string;
  revokedAt?: string | null;
  maxUses: number;
  uses: number;
  open: boolean;
}

/**
 * A flight id as people read it: `UAL60-KSFO-2026-11-27` is "UAL60 from KSFO,
 * Nov 27" (flight ids are natural keys: the flight, where it leaves, the day).
 */
export function flightText(flightId: string): string {
  const [flight, origin, ...date] = flightId.split('-');
  const day = date.length === 3 ? dayOf(`${date.join('-')}T12:00:00Z`) : '';
  if (flight === undefined || origin === undefined || day === '') {
    return flightId;
  }
  return `${flight} from ${origin}, ${day}`;
}

/** "Invite for Sam" (or "for a friend"), or "UAL60 from KSFO, Nov 27, shared by Sam". */
export function inviteTitle(invite: InviteLike): string {
  if (invite.kind === 'INVITE') {
    return `Invite for ${invite.name ?? 'a friend'}`;
  }
  const flight =
    invite.flightId === null || invite.flightId === undefined
      ? 'A flight'
      : flightText(invite.flightId);
  return `${flight}, shared by ${invite.createdBy.name}`;
}

/**
 * Where an invite stands, with its tone: open until a day ("Open until Dec
 * 5", a share with its places left), or why it's closed: revoked, used,
 * expired.
 */
export function inviteState(invite: InviteLike, now: Date): { text: string; tone: Tone } {
  if (invite.revokedAt !== null && invite.revokedAt !== undefined) {
    return { text: `Revoked ${dayOf(invite.revokedAt)}`, tone: 'neutral' };
  }
  if (invite.open) {
    const left = invite.maxUses - invite.uses;
    const places =
      invite.kind === 'SHARE' ? ` · ${String(left)} of ${String(invite.maxUses)} left` : '';
    return { text: `Open until ${dayOf(invite.expiresAt)}${places}`, tone: 'ok' };
  }
  if (invite.uses >= invite.maxUses) {
    return { text: invite.kind === 'INVITE' ? 'Used' : 'All used', tone: 'neutral' };
  }
  return {
    text:
      Date.parse(invite.expiresAt) <= now.getTime()
        ? `Expired ${dayOf(invite.expiresAt)}`
        : 'Closed',
    tone: 'neutral',
  };
}

export interface RedemptionLike {
  user: { name: string };
  redeemedAt: string;
  newUser: boolean;
}

/** Who joined from an invite: "Sam joined Nov 4", or for a share "Alex followed Nov 4" (a phone already here). */
export const redemptionText = (redemption: RedemptionLike): string =>
  `${redemption.user.name} ${redemption.newUser ? 'joined' : 'followed'} ${dayOf(redemption.redeemedAt)}`;

export interface PersonLike {
  role: 'OWNER' | 'MEMBER';
  createdAt: string;
  removedAt?: string | null;
  deviceCount: number;
}

/** A person's line: "Owner · 2 devices", "Joined Nov 3 · 1 device", "Removed Nov 5". */
export function personDetail(person: PersonLike): string {
  if (person.removedAt !== null && person.removedAt !== undefined) {
    return `Removed ${dayOf(person.removedAt)}`;
  }
  const devices = `${String(person.deviceCount)} device${person.deviceCount === 1 ? '' : 's'}`;
  return person.role === 'OWNER'
    ? `Owner · ${devices}`
    : `Joined ${dayOf(person.createdAt)} · ${devices}`;
}

/** A member's monthly budget in dollars: empty for an equal share (null), else 0 or more. */
export function checkMemberCap(
  text: string,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = text.trim().replace(/^\$/u, '');
  if (trimmed === '') {
    return { ok: true, value: null };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0) {
    return { ok: false, error: 'Dollars, 0 or more; empty for an equal share.' };
  }
  return { ok: true, value };
}

/** How many new accounts one flight share may make: a whole number, 1 to 100. */
export function checkShareMaxUses(
  text: string,
): { ok: true; value: number } | { ok: false; error: string } {
  const trimmed = text.trim();
  const value = Number(trimmed);
  if (trimmed === '' || !Number.isInteger(value) || value < 1 || value > 100) {
    return { ok: false, error: 'A whole number from 1 to 100.' };
  }
  return { ok: true, value };
}
