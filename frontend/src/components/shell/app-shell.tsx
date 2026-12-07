import { Outlet, useMatches } from '@tanstack/react-router';
import { useEffect } from 'react';

import { AppIcon } from '@/components/board/app-icon.tsx';
import { TabBar } from '@/components/board/tab-bar.tsx';
import { Toolbar } from '@/components/board/toolbar.tsx';
import { SetupCard } from '@/components/setup/setup-card.tsx';
import { useSpendShown } from '@/components/setup/use-setup.ts';

import { AppSidebar } from './app-sidebar.tsx';
import { TabLink } from './links.tsx';
import { LiveStatus } from './live-status.tsx';

const current = { current: true } as const;

/** The page's title: the deepest route's `staticData.title`, in the toolbar and the browser's tab. */
function usePageTitle(): string | undefined {
  const matches = useMatches();
  const title = matches.findLast((match) => match.staticData.title !== undefined)?.staticData.title;
  useEffect(() => {
    document.title = title === undefined ? 'Deplane Server' : `${title} · Deplane Server`;
  }, [title]);
  return title;
}

/**
 * The toolbar's title, the page's h1. On a phone, where there's no sidebar,
 * the app's icon and name come with it: the icon, then "Deplane Server" over
 * the page's title. From 840px the sidebar's status box has them.
 */
function ToolbarTitle({ title }: { title: string | undefined }) {
  return (
    <div className="flex items-center gap-2.5">
      <AppIcon size={32} className="-my-0.5 min-[840px]:hidden" />
      <div className="flex min-w-0 flex-col">
        <span className="text-[12px] leading-[15px] font-semibold text-dim min-[840px]:hidden">
          Deplane Server
        </span>
        <h1 className="m-0 text-headline">{title ?? 'Deplane Server'}</h1>
      </div>
    </div>
  );
}

/**
 * The window:the glass sidebar beside a column of panels under the glass
 * toolbar on a desktop; under 840px the toolbar on top, the panels in one
 * column and the glass tab bar at the bottom (Overview, Flights, Spend,
 * Phones, Settings). Each route's component is the column (<Outlet />).
 */
export function AppShell() {
  const title = usePageTitle();
  // A Preview Server spends nothing, and its viewer can't see the spend: no Spend.
  const spendShown = useSpendShown();
  return (
    <div className="flex min-h-svh">
      <div className="sticky top-0 hidden h-svh flex-none p-3 pr-0 min-[840px]:block">
        <AppSidebar className="h-full overflow-y-auto" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3.5 px-lg pt-3 pb-[112px] min-[840px]:pr-xl min-[840px]:pb-xl min-[840px]:pl-3">
        <div className="sticky top-3 z-10">
          <Toolbar title={<ToolbarTitle title={title} />}>
            <LiveStatus />
          </Toolbar>
        </div>
        {/* A phone has no sidebar: the preview card sits above the page instead,
            on the page's colour and over the Overview's globe, which reaches up
            under the toolbar (overview/hero.tsx). Empty when there's no card. */}
        <div className="relative z-[1] rounded-[12px] bg-bg empty:hidden min-[840px]:hidden">
          <SetupCard className="mx-0 mb-0" />
        </div>
        <main className="flex min-w-0 flex-col gap-md">
          <Outlet />
        </main>
      </div>
      <div className="fixed inset-x-3 bottom-4 z-20 min-[840px]:hidden">
        <TabBar>
          <TabLink
            to="/"
            icon="overview"
            label="Overview"
            activeOptions={{ exact: true }}
            activeProps={current}
          />
          <TabLink to="/flights" icon="flights" label="Flights" activeProps={current} />
          {spendShown ? (
            <TabLink to="/spend" icon="spend" label="Spend" activeProps={current} />
          ) : null}
          <TabLink to="/phones" icon="phones" label="Phones" activeProps={current} />
          <TabLink to="/settings" icon="settings" label="Settings" activeProps={current} />
        </TabBar>
      </div>
    </div>
  );
}
