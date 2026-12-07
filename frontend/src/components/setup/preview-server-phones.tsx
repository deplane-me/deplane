import { Panel } from '@/components/board/panel.tsx';
import { phoneCount } from '@/model/setup-copy.ts';

import { useSetup } from './use-setup.ts';

/** A Preview Server's phones: how many are paired, never who (they're other people's). */
export function PreviewServerPhones() {
  const count = useSetup()?.phonesPaired;
  return (
    <Panel eyebrow="Paired phones">
      <p className="m-0 font-mono text-value tabular-nums">
        {count === undefined ? '—' : phoneCount(count)}
      </p>
      <p className="m-0 text-note text-dim">
        Phones paired to this Preview Server. Everyone shares one set of preview flights; names and
        keys aren’t shown here.
      </p>
    </Panel>
  );
}
