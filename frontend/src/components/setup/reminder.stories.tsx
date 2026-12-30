import type { Meta, StoryObj } from '@storybook/react-vite';

import { Button } from '@/components/board/button.tsx';

import { APP_STORE } from './guide.ts';
import { Reminder } from './reminder.tsx';

const meta = {
  title: 'Setup/Reminder',
  component: Reminder,
  args: {
    title: 'No phone is paired',
    children:
      'The server keeps polling your 2 flights, but alerts and Live Activities have nowhere to go.',
    actions: <Button variant="prominent">Pair a Phone</Button>,
  },
  parameters: {
    docs: {
      description: {
        component:
          'One line above the Overview: no FlightAware key (its Add a Key goes to Settings › FlightAware, where the key field and its guide are; the Mac app’s Overview says the same), a server set up that then lost its last phone, or a Preview Server’s “Try it on your iPhone”. Neutral, with a blue button: not amber, which is the sidebar’s preview card’s alone.',
      },
    },
  },
} satisfies Meta<typeof Reminder>;
export default meta;
type Story = StoryObj<typeof meta>;

export const NoKey: Story = {
  args: {
    icon: 'flights',
    title: 'Add a FlightAware key for real flights',
    children: 'Until then, flights are Preview flights: made up, and free.',
    actions: (
      <Button variant="prominent" href="/settings#flightaware">
        Add a Key
      </Button>
    ),
  },
};

/** The key removed with real flights saved. */
export const KeyRemoved: Story = {
  args: {
    icon: 'flights',
    title: 'Add a FlightAware key to start real flights again',
    children:
      'Your 2 real flights stopped updating, and pick up where they left off once there’s a key.',
    actions: (
      <Button variant="prominent" href="/settings#flightaware">
        Add a Key
      </Button>
    ),
  },
};

export const NoPhone: Story = {};

export const TryItOnYourIPhone: Story = {
  args: {
    title: 'Try it on your iPhone',
    children: 'Deplane opens on this demo by itself the first time you launch it.',
    actions: (
      <Button variant="prominent" href={APP_STORE.href}>
        {APP_STORE.label}
      </Button>
    ),
  },
};
