import type { Meta, StoryObj } from '@storybook/react-vite';

import { Panel } from './panel.tsx';
import { RouteMap } from './route-map.tsx';

const EWR = { code: 'EWR', at: [-74.1687, 40.6925] as [number, number] };
const SFO = { code: 'SFO', at: [-122.375, 37.619] as [number, number] };
const MEL = { code: 'MEL', at: [144.8433, -37.6733] as [number, number] };

const meta = {
  title: 'Board/Flights/RouteMap',
  component: RouteMap,
  args: {
    from: EWR,
    to: SFO,
    plane: 'along',
    share: 0.64,
    label: 'Map: EWR to SFO, 64% flown',
    gl: false,
  },
  decorators: [
    (Story) => (
      <Panel eyebrow="UA 60 · EWR → SFO">
        <Story />
      </Panel>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          'A flight’s route: the great circle between its airports, the part flown in sky, the plane where it last was (or `share` of the way along). Heard as one picture, `label`.\n\nMapLibre, loaded on first use, draws it over the world’s coastlines with no tiles, so it fetches nothing; without WebGL, and while it loads, the flat drawing (`gl={false}`) does. On a flight’s page, under its head.',
      },
    },
  },
} satisfies Meta<typeof RouteMap>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The flat drawing: what shows without WebGL, and while MapLibre loads. */
export const InTheAir: Story = {};

export const BeforeItLeaves: Story = {
  args: { plane: null, share: 0, label: 'Map: EWR to SFO' },
};

/** Across the antimeridian: the line goes the short way, over the Pacific. */
export const AcrossThePacific: Story = {
  args: { from: SFO, to: MEL, share: 0.3, label: 'Map: SFO to MEL, 30% flown' },
};

/** MapLibre over the coastlines (WebGL). Not in the test run: headless browsers may have no GPU. */
export const WithMapLibre: Story = {
  tags: ['!test'],
  args: { gl: true },
};
