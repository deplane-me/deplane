import type { Meta, StoryObj } from '@storybook/react-vite';

import { AppIcon } from './app-icon.tsx';
import { Row } from './story-helpers.tsx';

const meta = {
  title: 'Board/Brand/AppIcon',
  component: AppIcon,
  args: { size: 32 },
  parameters: {
    docs: {
      description: {
        component:
          "The app's icon, the Mac app's, as an image with an empty alt: decoration, since the name \"Deplane Server\" is always beside it. 32px in the phone's toolbar, 36px in the sidebar's status box. Not the favicon.",
      },
    },
  },
} satisfies Meta<typeof AppIcon>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Sizes: Story = {
  render: () => (
    <Row>
      <AppIcon size={32} />
      <AppIcon size={36} />
      <AppIcon size={64} />
    </Row>
  ),
};
