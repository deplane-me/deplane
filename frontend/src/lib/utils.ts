import { createCn } from 'cn/config';

import { BOARD_SCALES } from '@/styles/tokens.ts';

/**
 * Class names joined, later ones winning a conflict (clsx and tailwind-merge),
 * knowing the Board's named scales (styles/tokens.ts, generated): without
 * them `text-eyebrow text-dim` would keep only the colour, as if both were
 * colours.
 */
export const cn = createCn({ extend: { theme: BOARD_SCALES } });
