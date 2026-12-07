import { GUIDE_URL, guideSchema } from '@/components/setup/guide.ts';

import json from './flightaware-guide.json';

// The website's guide.json (https://deplane.me/flightaware/guide.json), a
// copy for the tests and the stories: the app itself reads the live one.

export const GUIDE = guideSchema.parse(json);

/** Whether a request is for the website's guide. */
export const isGuide = (url: string) => url === GUIDE_URL;

/** The website answering guide.json, as `fetch` would. */
export const guideResponse = () => Response.json(json);
