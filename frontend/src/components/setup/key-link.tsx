import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { FLIGHTAWARE_GROUP, focusSoon, KEY_FIELD } from './fields.ts';

/**
 * A link to Settings › FlightAware that focuses its key field: the field and
 * how to get a key (the guide) are there, and only there.
 */
export function KeyLink({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <Link
      to="/settings"
      hash={FLIGHTAWARE_GROUP}
      className={className}
      onClick={() => {
        focusSoon(KEY_FIELD);
      }}
    >
      {children}
    </Link>
  );
}
