import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';

afterEach(cleanup);

// The Storybook stories render in Chromium in the same run (vite.config.ts),
// and a busy machine can take more than findBy's default second to settle;
// GitHub's runners took over 5 s to show a page's heading (#106).
configure({ asyncUtilTimeout: 15_000 });

// jsdom has no layout: the router scrolls to the top on each navigation.
globalThis.scrollTo = () => {};
// ...and to a link's hash (Settings › FlightAware's #flightaware). codegen.spec.ts runs in node, with no DOM.
if (typeof Element !== 'undefined') {
  Element.prototype.scrollIntoView = () => {};
}
