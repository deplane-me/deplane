import type { Meta, StoryObj } from '@storybook/react-vite';

import { Button } from '@/components/board/button.tsx';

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
          'One line above the Overview instead of the setup panel, once the server was set up and then lost a step (its last phone), or a Preview Server’s “Try it on your iPhone”. Neutral, with a blue button: not amber, which is the sidebar’s preview card’s alone.',
      },
    },
  },
} satisfies Meta<typeof Reminder>;
export default meta;
type Story = StoryObj<typeof meta>;

export const NoPhone: Story = {};

export const TryItOnYourIPhone: Story = {
  args: {
    title: 'Try it on your iPhone',
    children: 'Deplane opens on this demo by itself the first time you launch it.',
    actions: (
      <Button variant="prominent" href="#">
        Get Deplane on the App Store
      </Button>
    ),
  },
};
