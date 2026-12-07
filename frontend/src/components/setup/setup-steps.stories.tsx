import type { Meta, StoryObj } from '@storybook/react-vite';

import { Button } from '@/components/board/button.tsx';
import { GUIDE } from '@/test/guide.ts';

import { FoldedGuide } from './key-guide.tsx';
import { SetupPanel, SetupStep } from './setup-steps.tsx';

const meta = {
  title: 'Setup/SetupPanel',
  component: SetupPanel,
  args: {
    title: 'Two steps to track real flights',
    intro:
      'Look around with made-up flights first if you like. Real flight times come from FlightAware with your own key, and alerts go to a paired iPhone.',
    done: 0,
    children: null,
  },
  parameters: {
    docs: {
      description: {
        component:
          'The Overview’s setup panel: SET UP, a headline, the progress and its steps (SetupStep). The step to do has a blue number; a done one a green tick and folds to one line. Nothing here is amber: the sidebar’s card is the one place preview is said.',
      },
    },
  },
} satisfies Meta<typeof SetupPanel>;
export default meta;
type Story = StoryObj<typeof meta>;

export const NothingSetUp: Story = {
  args: {
    children: (
      <>
        <SetupStep
          number={1}
          state="current"
          title="Add your FlightAware key"
          why="Flight times, gates and positions come from FlightAware’s AeroAPI."
        >
          {/* KeyGuide shows this once it has read the website's guide.json (here a copy). */}
          <FoldedGuide guide={GUIDE} />
        </SetupStep>
        <SetupStep
          number={2}
          state="next"
          title="Pair your iPhone"
          why="Works now, with the made-up flights. They turn real once the key is in."
          action={<Button small>Show Pairing Link</Button>}
        />
      </>
    ),
  },
};

export const KeySaved: Story = {
  args: {
    title: 'Real flights are on. One more step',
    intro:
      'The key works and preview flights are off. Pair your iPhone so the server can send alerts and Live Activities to it.',
    done: 1,
    children: (
      <>
        <SetupStep
          number={1}
          state="done"
          title="FlightAware key saved"
          why="Key ending omkY · The key works. · $0.00 used this month"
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
