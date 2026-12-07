import type { Meta, StoryObj } from '@storybook/react-vite';

import { Icon } from './icon.tsx';
import { ICON_NAMES } from './icons.ts';
import { Row } from './story-helpers.tsx';

const meta = {
  title: 'Board/Navigation/Icon',
  component: Icon,
  args: { name: 'flights', size: 22 },
  argTypes: { name: { control: 'select', options: ICON_NAMES } },
  decorators: [
    (Story) => (
      <div className="text-dim">
        <Story />
      </div>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          "The app's line icons, 1.8 stroke, round caps, in currentColor.\n\nNames: overview, flights, spend, activity, phones, logs, settings, search, plus, empty. Decorative: give the control beside it the words, or the button an `aria-label`.",
      },
    },
  },
} satisfies Meta<typeof Icon>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const All: Story = {
  render: () => (
    <Row className="gap-5">
      {ICON_NAMES.map((name) => (
        <Icon key={name} name={name} size={22} />
      ))}
    </Row>
  ),
};
