import type { Times } from '../providers/observation.js';
import type { Phase } from './phase.js';

/**
 * Since when a flight has been taxiing: its gate-out time while it taxis out,
 * its wheels-on while it taxis in. null when it isn't: at a gate, in the air
 * or cancelled. By the times, not the phase, as a diverted flight's phase
 * says nothing about where it is.
 */
export function taxiingSince(phase: Phase, times: Times): Date | null {
  if (phase === 'cancelled' || times.actualIn !== null) {
    return null;
  }
  if (times.actualOn !== null) {
    return times.actualOn;
  }
  return times.actualOff === null ? times.actualOut : null;
}
