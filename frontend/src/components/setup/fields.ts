// Settings › FlightAware's key field, where every "add a key" goes: the
// Overview's key card, the sidebar's preview card, the saved key's Change.
export const KEY_FIELD = 'aeroapi-key';

/** Settings' FlightAware group, by its id: the links' hash. */
export const FLIGHTAWARE_GROUP = 'flightaware';

/** Focuses a field once the page it's on has rendered. */
export function focusSoon(id: string): void {
  setTimeout(() => {
    document.querySelector<HTMLElement>(`#${id}`)?.focus();
  }, 60);
}
