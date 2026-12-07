import { createFileRoute } from '@tanstack/react-router';

import { useCanManageServer } from '@/api/viewer.ts';
import { PairPanel } from '@/components/pairing.tsx';
import { ApiKeysPanel, PairedPhonesPanel } from '@/components/phones/lists.tsx';
import { PreviewServerPhones } from '@/components/setup/preview-server-phones.tsx';
import { GetTheAppPanel } from '@/components/setup/reminders.tsx';
import { useSetupView } from '@/components/setup/use-setup.ts';

// Phones: pairing one (a one-time code), the paired phones with when each
// was last seen, and the API keys apart from them (model/phones.ts says
// which keys are phones). A Preview Server pairs none (the app opens there
// by itself) and lists none of them: a count. A member (api/viewer.ts)
// pairs another phone of their own, and sees no one's keys.
export const Route = createFileRoute('/phones')({
  staticData: { title: 'Phones' },
  component: Phones,
});

function Phones() {
  const previewServer = useSetupView()?.previewServer === true;
  const admin = useCanManageServer();
  if (previewServer) {
    return (
      <>
        <GetTheAppPanel />
        <PreviewServerPhones />
      </>
    );
  }
  if (admin === false) {
    return <PairPanel own />;
  }
  return (
    <>
      <PairPanel />
      <PairedPhonesPanel />
      <ApiKeysPanel />
    </>
  );
}
