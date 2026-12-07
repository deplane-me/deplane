import type { Meta, StoryObj } from '@storybook/react-vite';

import { Button } from '@/components/board/button.tsx';

import { SetupPanel, SetupStep } from './setup-steps.tsx';

const meta = {
  title: 'Setup/SetupPanel',
  component: SetupPanel,
  args: {
    title: 'Real flights are on. One more step',
    intro:
      'The key works and preview flights are off. Pair your iPhone so the server can send alerts and Live Activities to it.',
    done: 1,
    children: null,
  },
  parameters: {
    docs: {
      description: {
        component:
          'The Overview’s setup panel, once the FlightAware key is in and no phone is paired: SET UP, a headline, the progress and its steps (SetupStep). The key’s step is done, one line, its Change going to Settings › FlightAware; the phone’s step has a blue number. With no key the Overview has the key’s card instead (KeyReminder): the key field and its guide are Settings’ alone. Nothing here is amber: the sidebar’s card is the one place preview is said.',
      },
    },
  },
} satisfies Meta<typeof SetupPanel>;
export default meta;
type Story = StoryObj<typeof meta>;

export const KeySaved: Story = {
  args: {
    children: (
      <>
        <SetupStep
          number={1}
          state="done"
          title="FlightAware key saved"
          why="Key ending omkY · $0.00 used this month"
          action={<Button small>Change</Button>}
        />
        <SetupStep
          number={2}
          state="current"
          title="Pair your iPhone"
          why="Scan the code with the Deplane app."
        />
      </>
    ),
  },
};
