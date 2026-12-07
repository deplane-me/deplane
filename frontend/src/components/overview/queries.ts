import { useQuery } from '@tanstack/react-query';

import { overviewActivity, overviewFlights } from '@/api/overview.ts';
import { pairedDevices } from '@/api/pairing.ts';
import { serverInfo, usageSummary } from '@/api/shell.ts';
import { browserTimeZone, spendDetail } from '@/api/spend.ts';
import { useMode } from '@/api/use-mode.ts';
import { useCanManageServer } from '@/api/viewer.ts';

// The Overview's queries, in the page's data source (?mode=): each panel asks for
// what it shows, and TanStack Query asks the server once for all of them.
// The admin ones (all but the flights) only once the server says this
// browser may manage it (api/viewer.ts): a Preview Server refuses them.

/** Whether the admin queries may be sent: only once the server said so. */
const useAdmin = () => useCanManageServer() === true;

/** The tracked flights, with their places and arrival times. */
export const useFlights = () => useQuery(overviewFlights(useMode())).data;

/** This month's spend against the cap (the shell's). */
export const useUsage = () => useQuery({ ...usageSummary(useMode()), enabled: useAdmin() }).data;

/** The month's spend in detail: the days, the caps, the latest calls. */
export const useSpend = () =>
  useQuery({ ...spendDetail(useMode(), browserTimeZone()), enabled: useAdmin() }).data;

/** The paired devices (the same in every data source). */
export const useDevices = () => useQuery({ ...pairedDevices(), enabled: useAdmin() }).data;

/** The week's polls and pushes, and the latest events. */
export const useActivity = () =>
  useQuery({ ...overviewActivity(useMode(), browserTimeZone()), enabled: useAdmin() }).data;

/** The server process. */
export const useServer = () => useQuery({ ...serverInfo(useMode()), enabled: useAdmin() }).data;
