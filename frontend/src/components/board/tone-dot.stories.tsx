import type { Meta, StoryObj } from '@storybook/react-vite';

import { Row } from './story-helpers.tsx';
import { ToneDot } from './tone-dot.tsx';

const meta = {
  title: 'Board/Status/ToneDot',
  component: ToneDot,
  args: { tone: 'ok', label: 'On time' },
  parameters: {
    docs: {
      description: {
        component:
          "A status as a dot, in its tone: ok green, late amber, broken red, air sky, neutral faint.\n\nUse `halo` only for the page's verdict. Give it a `label` when the dot stands alone; beside a word it's decoration.\n\n**Tones** (the only colours that mean anything): `ok` on time, up, connected · `late` late, look at this, a cap near · `broken` crashed, failed, cancelled · `air` in the air · `neutral` nothing to say.",
      },
    },
  },
} satisfies Meta<typeof ToneDot>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Tones: Story = {
  render: () => (
    <Row className="gap-5">
      <ToneDot tone="ok" label="ok" />
      <ToneDot tone="late" label="late" />
      <ToneDot tone="broken" label="broken" />
      <ToneDot tone="air" label="air" />
      <ToneDot tone="neutral" label="neutral" />
      <ToneDot tone="ok" halo label="All normal" />
    </Row>
  ),
};

export const Halo: Story = { args: { tone: 'late', halo: true, label: 'Near the day cap' } };
