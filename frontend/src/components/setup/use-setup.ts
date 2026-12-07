import { useQuery } from '@tanstack/react-query';

import { pairedDevices } from '@/api/pairing.ts';
import { setupStatus } from '@/api/setup.ts';
import { useCanManageServer, useIsMember } from '@/api/viewer.ts';
import { pairedPhones } from '@/model/phones.ts';
import { phoneCount } from '@/model/setup-copy.ts';
import { type SetupStatus, type SetupView, setupView } from '@/model/setup.ts';

/**
 * The server's setupStatus; undefined until it's read (or from a server too
 * old to say), and for a member, who isn't asked it (api/viewer.ts).
 */
export const useSetup = (): SetupStatus | undefined =>
  useQuery({ ...setupStatus(), enabled: !useIsMember() }).data;

/** What setupStatus means for the page (model/setup.ts); undefined until it's read. */
export function useSetupView(): SetupView | undefined {
  const status = useSetup();
  return status === undefined ? undefined : setupView(status);
}

/** Whether this is a Preview Server (PREVIEW_ONLY): no Spend, no settings, phones counted only. */
const usePreviewServer = (): boolean => useSetup()?.previewOnly === true;

/**
 * Whether the navigation has Spend: not on a Preview Server, which spends
 * nothing, nor where this browser can't manage the server (api/viewer.ts).
 */
export function useSpendShown(): boolean {
  const previewServer = usePreviewServer();
  const admin = useCanManageServer();
  return !previewServer && admin !== false;
}

/**
 * The sidebar's Phones count, plain like the others: how many are paired,
 * or a Preview Server's count, which lists no phones (nor to a browser
 * that can't manage the server, api/viewer.ts).
 */
export function usePhonesCount(): string | undefined {
  const status = useSetup();
  const previewServer = status?.previewOnly === true;
  const admin = useCanManageServer() === true;
  const devices = useQuery({ ...pairedDevices(), enabled: admin && !previewServer }).data;
  if (status !== undefined && previewServer) {
    return phoneCount(status.phonesPaired);
  }
  return devices === undefined ? undefined : String(pairedPhones(devices).length);
}
