import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';

import { KeyValueRow } from './key-value-row.tsx';
import { Panel } from './panel.tsx';

const meta = {
  title: 'Board/Layout/KeyValueRow',
  component: KeyValueRow,
  args: { label: 'Running as', mono: true, children: 'Kubernetes · deplane-7c9d4b' },
  decorators: [
    (Story) => (
      <Panel rows>
        <Story />
      </Panel>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          'A label and its value on a panel: words, `mono` for ids, versions and money, or a `tone` to show it as a StatusTag.\n\nUse inside `Panel rows` or `SettingsGroup`. The label is what a person calls it ("Database"), not a field name.',
      },
    },
  },
} satisfies Meta<typeof KeyValueRow>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Mono: Story = {};

export const Tone: Story = {
  args: { label: 'AeroAPI key', mono: false, tone: 'ok', children: 'Works' },
};

export const Words: Story = {
  args: { label: 'Updates', mono: false, children: 'From your deploy, not the app' },
};

/** A phone's width: the whole screen is 390 px. */
const PHONE = 390;

/**
 * A long value at a phone's width (Settings › Diagnostics): it wraps under
 * itself, between words first and inside the host only where it must, and
 * never runs off the right edge; its label stays on one line.
 */
export const LongValueOnAPhone: Story = {
  args: {
    label: 'OpenTelemetry',
    children: 'Sending traces and metrics to otel-collector.tracing.svc.cluster.local:4318',
  },
  decorators: [
    (Story) => (
      <div style={{ width: PHONE }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas }) => {
    const value = canvas.getByText(/^Sending traces and metrics to/u);
    const label = canvas.getByText('OpenTelemetry');
    const row = value.parentElement;
    if (row === null) {
      throw new Error('The value has no row');
    }
    const edge = row.getBoundingClientRect().right;
    await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
    await expect(value.getBoundingClientRect().right).toBeLessThanOrEqual(edge);
    await expect(value.getBoundingClientRect().height).toBeGreaterThan(
      label.getBoundingClientRect().height,
    );
    // The label on one line: as tall as one line of itself.
    await expect(label.getClientRects()).toHaveLength(1);
  },
};

/** A long database URL, as Settings › Server's Database row has it, at a phone's width. */
export const LongMonoOnAPhone: Story = {
  args: {
    label: 'Database',
    children: 'Postgres 17 · deplane-db-rw.deplane.svc.cluster.local:5432/deplane',
  },
  decorators: LongValueOnAPhone.decorators,
  play: async ({ canvas }) => {
    const row = canvas.getByText('Database').parentElement;
    if (row === null) {
      throw new Error('The label has no row');
    }
    await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
  },
};
