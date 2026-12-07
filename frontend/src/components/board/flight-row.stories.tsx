import type { Meta, StoryObj } from '@storybook/react-vite';

import { FlightRow } from './flight-row.tsx';
import { Panel } from './panel.tsx';

const meta = {
  title: 'Board/Flights/FlightRow',
  component: FlightRow,
  args: {
    href: '#ua60',
    code: 'UA 60',
    from: 'EWR',
    to: 'SFO',
    tone: 'air',
    status: 'In the air',
    time: 'lands 11:42 AM',
    cost: '$0.12',
  },
  decorators: [
    (Story) => (
      <Panel eyebrow="Tracked flights" rows>
        <Story />
      </Panel>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          'A tracked flight: number, route, status tag, its time on the right and, optionally, what it cost under it.\n\nIn `Panel rows`. With `href` the whole row is a link to the flight.',
      },
    },
  },
} satisfies Meta<typeof FlightRow>;
export default meta;
type Story = StoryObj<typeof meta>;

export const InTheAir: Story = {};

export const Tracked: Story = {
  render: () => (
    <>
      <FlightRow
        href="#ua60"
        code="UA 60"
        from="EWR"
        to="SFO"
        tone="air"
        status="In the air"
        time="lands 11:42 AM"
        cost="$0.12"
      />
      <FlightRow
        href="#ua2012"
        code="UA 2012"
        from="DEN"
        to="ORD"
        tone="ok"
        status="On time"
        time="dep 2:05 PM"
      />
      <FlightRow
        href="#qf3"
        code="QF 3"
        from="SYD"
        to="HNL"
        tone="late"
        status="Delayed 35 min"
        time="dep 9:40 PM"
      />
    </>
  ),
};

export const NotALink: Story = { args: { href: undefined, tone: 'neutral', status: 'Landed' } };

/** The Flights page: the next poll under the time instead of a cost. */
export const NextPoll: Story = { args: { cost: undefined, note: 'next in 4 min' } };

/** Two days of one number on one route: each row says its day, or they'd read the same. */
export const SameNumberTwoDays: Story = {
  render: () => (
    <>
      <FlightRow
        href="#qf3-28"
        code="QF 3"
        from="AKL"
        to="JFK"
        day="Sat 28 Nov"
        tone="broken"
        status="Cancelled"
        time="dep 5:40 AM"
        note="not polling"
      />
      <FlightRow
        href="#qf3-29"
        code="QF 3"
        from="AKL"
        to="JFK"
        day="Sun 29 Nov"
        tone="ok"
        status="On time"
        time="dep 5:46 AM"
        note="next 7:55 PM"
      />
    </>
  ),
};
