import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';

import { SettingsGroup } from '@/components/board/settings-group.tsx';

import { type UpdatesInfo, UpdatesRows, VersionRow } from './version.tsx';

/** The Version and Updates rows as Settings › Server shows them. */
function ServerRows({
  release,
  build,
  updates,
  platform,
}: {
  release: string;
  build: string;
  updates: UpdatesInfo;
  platform: string;
}) {
  return (
    <SettingsGroup title="Server">
      <VersionRow release={release} build={build} />
      <UpdatesRows updates={updates} platform={platform} />
    </SettingsGroup>
  );
}

const V020 = { version: '0.2.0', url: 'https://github.com/deplane-me/deplane/releases/tag/v0.2.0' };

const meta = {
  title: 'Settings/Version and updates',
  component: ServerRows,
  args: {
    release: '0.2.0',
    build: '0.2.0',
    platform: 'docker',
    updates: { status: 'UP_TO_DATE', latest: V020, problem: null },
  },
  parameters: {
    docs: {
      description: {
        component:
          'Settings › Server’s Version and Updates rows. Version links a release to its GitHub release, and a build of main (`<run>-<sha>`) to its commit. Updates says what the server found when it last asked GitHub (every 6 hours; the browser never asks): up to date, a newer release with this platform’s steps, ahead (a build of main), or couldn’t check. The server never updates itself.',
      },
    },
  },
} satisfies Meta<typeof ServerRows>;
export default meta;
type Story = StoryObj<typeof meta>;

export const UpToDate: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('link', { name: '0.2.0' })).toHaveAttribute(
      'href',
      'https://github.com/deplane-me/deplane/releases/tag/v0.2.0',
    );
    await expect(canvas.getByText('Up to date')).toBeVisible();
  },
};

export const AvailableOnDocker: Story = {
  args: {
    release: '0.1.0',
    build: '0.1.0',
    updates: {
      status: 'AVAILABLE',
      latest: V020,
      releasesBehind: 2,
      problem: null,
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('2 releases behind — 0.2.0 available')).toBeVisible();
    await expect(canvas.getByText('docker compose pull && docker compose up -d')).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'How to upgrade' })).toBeVisible();
  },
};

export const AvailableOnKubernetes: Story = {
  args: { ...AvailableOnDocker.args, platform: 'kubernetes' },
};

export const AvailableOnTheMac: Story = {
  args: { ...AvailableOnDocker.args, platform: 'macos' },
};

export const AheadOnMain: Story = {
  args: {
    release: '0.2.1-dev',
    build: '95-81a4937',
    platform: 'kubernetes',
    updates: { status: 'AHEAD', latest: V020, problem: null },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('link', { name: '95-81a4937' })).toHaveAttribute(
      'href',
      'https://github.com/deplane-me/deplane/commit/81a4937',
    );
    await expect(canvas.getByText('Ahead of latest release')).toBeVisible();
  },
};

export const CouldntCheck: Story = {
  args: {
    release: '0.2.0',
    build: 'unknown',
    updates: {
      status: 'UNKNOWN',
      latest: null,
      problem:
        'GitHub’s rate limit for this address is used up (60 requests an hour without a sign-in); it will be tried again later.',
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Couldn’t check')).toBeVisible();
    await expect(canvas.queryByRole('link')).toBeNull();
  },
};

export const Off: Story = {
  args: { updates: { status: 'OFF', latest: null, problem: null } },
};
