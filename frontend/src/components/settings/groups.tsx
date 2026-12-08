import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';

import { serverDetails } from '@/api/settings.ts';
import { KeyValueRow } from '@/components/board/key-value-row.tsx';
import { Segmented } from '@/components/board/segmented.tsx';
import { SettingsGroup } from '@/components/board/settings-group.tsx';
import { UpdatesRows, VersionRow } from '@/components/settings/version.tsx';
import { valueOrDash } from '@/model/text.ts';
import { applyTheme, savedTheme, type Theme } from '@/theme.ts';

// Settings' other groups (the Settings mock): this browser's theme and what
// the server runs as. Who can get in is access.tsx.

const THEMES: Record<string, Theme> = { System: 'system', Light: 'light', Dark: 'dark' };
const LABELS: Record<Theme, string> = { system: 'System', light: 'Light', dark: 'Dark' };

/** This browser's theme: System, Light or Dark (theme.ts keeps it). */
export function AppearanceGroup() {
  const [theme, setTheme] = useState<Theme>(savedTheme);
  return (
    <SettingsGroup
      title="Appearance"
      footer="Kept in this browser. System follows your computer’s light or dark setting."
    >
      <div className="flex flex-wrap items-center gap-md px-lg py-md">
        <span className="flex-1">Theme</span>
        <Segmented
          label="Theme"
          options={Object.keys(THEMES)}
          value={LABELS[theme]}
          onChange={(label) => {
            const next = THEMES[label] ?? 'dark';
            setTheme(next);
            applyTheme(next, { save: true });
          }}
        />
      </div>
    </SettingsGroup>
  );
}

/** The people on this server: a link to People, where friends are invited (also on a phone, which has no sidebar). */
export function PeopleGroup() {
  return (
    <SettingsGroup
      title="People"
      footer="Friends you invite get their own account and flights on this server."
    >
      <Link to="/people" className="flex items-center gap-md px-lg py-md text-text no-underline">
        <span className="flex-1">Invite friends, and see who’s on this server</span>
        <span aria-hidden="true" className="text-dim">
          ›
        </span>
      </Link>
    </SettingsGroup>
  );
}

/** What the server runs as, on what database, which build, and whether a newer release is out. */
export function ServerGroup() {
  const data = useQuery(serverDetails()).data;
  return (
    <SettingsGroup
      title="Server"
      footer="Uptime is the last 30 days, from the server’s own note of every minute it runs. The server asks GitHub for its latest release every hour, and only says when one is out: updates come from your deploy, never from here."
    >
      <KeyValueRow label="Running as" mono>
        {valueOrDash(data?.runningAs)}
      </KeyValueRow>
      <KeyValueRow label="Database" mono>
        {valueOrDash(data?.database)}
      </KeyValueRow>
      <VersionRow release={data?.release} build={data?.image} />
      <KeyValueRow label="Uptime" mono>
        {valueOrDash(data?.uptimeLine)}
      </KeyValueRow>
      <UpdatesRows updates={data?.updates} platform={data?.platform} />
    </SettingsGroup>
  );
}
