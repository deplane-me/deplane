// The key fields the preview card's link focuses: the setup's key step on
// the Overview, else Settings' key field.
export const KEY_FIELD = { overview: 'setup-key-input', settings: 'aeroapi-key' } as const;

/** Focuses a field once the page it's on has rendered. */
export function focusSoon(id: string): void {
  setTimeout(() => {
    document.querySelector<HTMLElement>(`#${id}`)?.focus();
  }, 60);
}
