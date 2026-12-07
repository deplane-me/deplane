import { useQuery } from '@tanstack/react-query';

import { trackedFlights } from '@/api/shell.ts';
import { useMode } from '@/api/use-mode.ts';
import { useCanManageServer } from '@/api/viewer.ts';
import { Sidebar } from '@/components/board/sidebar.tsx';
import { usePhonesCount, useSpendShown } from '@/components/setup/use-setup.ts';

import { NavLink } from './links.tsx';
import { SidebarFooter } from './sidebar-footer.tsx';
import { SidebarStatusLink, TrackedFlightLinks } from './sidebar-parts.tsx';

const current = { current: true } as const;

/**
 * The glass sidebar (desktop): the status box (the app and its verdict, or
 * the preview card), the pages, the tracked flights and the server's pages.
 * No Logs: the backend serves its process logs to no client (its audit
 * trail is Activity). A Preview Server has no Spend; where this browser
 * can't manage the server (a Preview Server's viewer, a member: api/viewer.ts),
 * no Activity, no People and no footer (the build) either. A phone (the tab
 * bar, five at most) reaches People from Settings.
 */
export function AppSidebar({ className }: { className?: string }) {
  const flights = useQuery(trackedFlights(useMode())).data;
  const spendShown = useSpendShown();
  const phones = usePhonesCount();
  const manages = useCanManageServer();
  const admin = manages !== false;
  // People only once the server said so: its queries would be refused otherwise.
  const owner = manages === true;
  return (
    <Sidebar
      label="Deplane Server"
      className={className}
      footer={admin ? <SidebarFooter /> : undefined}
    >
      <SidebarStatusLink />
      <NavLink
        to="/"
        icon="overview"
        label="Overview"
        activeOptions={{ exact: true }}
        activeProps={current}
      />
      <NavLink
        to="/flights"
        icon="flights"
        label="Flights"
        badge={flights?.length}
        activeOptions={{ exact: true }}
        activeProps={current}
      />
      {spendShown ? <NavLink to="/spend" icon="spend" label="Spend" activeProps={current} /> : null}
      {admin ? (
        <NavLink to="/activity" icon="activity" label="Activity" activeProps={current} />
      ) : null}
      <Sidebar.Section title="Tracked flights">
        <TrackedFlightLinks />
      </Sidebar.Section>
      <Sidebar.Section title="Server">
        <NavLink to="/phones" icon="phones" label="Phones" badge={phones} activeProps={current} />
        {owner ? <NavLink to="/people" icon="people" label="People" activeProps={current} /> : null}
        <NavLink to="/settings" icon="settings" label="Settings" activeProps={current} />
      </Sidebar.Section>
    </Sidebar>
  );
}
