import { useSearch } from '@tanstack/react-router';

import { useServer } from '@/components/overview/queries.ts';

/** The data source in the footer's words. */
const SOURCE_WORDS = { live: '', preview: ' · preview', mock: ' · mock' } as const;

/**
 * The sidebar's footer: who may use this server, and its build, with the
 * data source when the URL asks for one (`?mode=`); the setup's own data source goes
 * unsaid here, since the preview card says it. The sidebar has none where
 * this browser can't manage the server (api/viewer.ts), which would refuse
 * the server's info: useServer asks only once the server said it may.
 */
export function SidebarFooter() {
  const server = useServer();
  const asked = useSearch({ strict: false }).mode;
  return (
    <div className="flex flex-col gap-px px-2.5 py-1">
      <span className="font-medium">
        {server?.openAccess === false ? 'API keys required' : 'Open on your network'}
      </span>
      <span className="font-mono text-small text-dim">
        {server?.image ?? '—'} · web{asked === undefined ? '' : SOURCE_WORDS[asked]}
      </span>
    </div>
  );
}
