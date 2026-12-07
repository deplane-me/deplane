import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';

import { Globe } from './globe.tsx';

const SFO: [number, number] = [37.62, -122.38];
const EWR: [number, number] = [40.69, -74.17];
const DEN: [number, number] = [39.86, -104.67];
const ORD: [number, number] = [41.98, -87.9];

const meta = {
  title: 'Board/Figures/Globe',
  component: Globe,
  args: {
    routes: [
      { id: 'UA60', from: EWR, to: SFO, at: [40.1, -100.2], flying: true },
      { id: 'UA2012', from: DEN, to: ORD, flying: false },
    ],
    className: 'w-[420px] max-w-full',
  },
  parameters: {
    docs: {
      description: {
        component:
          "The Overview's backdrop: the Earth turning slowly to face the tracked flights, their routes as arcs (sky in the air, ink still to fly) and the one in the air where it was last seen.\n\nDrawn with cobe (WebGL), loaded only when it's drawn. With reduced motion, no WebGL, or `still`, a still gradient instead. Behind the verdict only, once per app: it's hidden from screen readers and never takes a click. Size and place it with `className`; it's square.",
      },
    },
  },
} satisfies Meta<typeof Globe>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The still picture: reduced motion, no WebGL, or `still`. */
export const Still: Story = {
  args: { still: true },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('canvas')).toBeNull();
    await expect(canvasElement.querySelector('[aria-hidden="true"]')).not.toBeNull();
  },
};

/** Drawn: turning to the flight in the air. */
export const Drawn: Story = {};

export const NoFlights: Story = {
  args: { routes: [] },
};
