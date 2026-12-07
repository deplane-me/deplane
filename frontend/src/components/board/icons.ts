// The app's line icons' names and paths (24×24, drawn as strokes by Icon).

export const ICON_NAMES = [
  'overview',
  'flights',
  'spend',
  'activity',
  'phones',
  'logs',
  'settings',
  'people',
  'search',
  'plus',
  'empty',
] as const;
export type IconName = (typeof ICON_NAMES)[number];

export const ICON_PATHS: Record<IconName, string> = {
  overview: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  flights:
    'M2.5 13.5l7-1.5 5-8h2.2l-2.2 7.6 4.7-.9 1.8-2.2h1.5l-1 3.7 1 3.7h-1.5l-1.8-2.2-4.7-.9 2.2 7.6h-2.2l-5-8-7-1.5z',
  spend:
    'M12 2v20M17 6.5c-1-1.5-2.8-2.3-5-2.3-2.8 0-4.6 1.4-4.6 3.5 0 4.6 9.6 2.6 9.6 7.6 0 2.1-2 3.6-5 3.6-2.3 0-4.2-.9-5.2-2.5',
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  phones: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2',
  logs: 'M4 5h16M4 10h16M4 15h10M4 20h7',
  settings: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4',
  people:
    'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a7 7 0 0 1 14 0v1M16 3.5a4 4 0 0 1 0 7M18 14.5a7 7 0 0 1 4 6.3V21',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5',
  plus: 'M12 5v14M5 12h14',
  empty: 'M4 7h16v12H4zM4 7l3-3h10l3 3M9 12h6',
};
