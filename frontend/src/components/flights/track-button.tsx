import { useMutation, useQueryClient } from '@tanstack/react-query';

import { addFlight, removeFlight } from '@/api/flights.ts';
import { queryKey } from '@/api/keys.ts';
import { useMode } from '@/api/use-mode.ts';
import { Button } from '@/components/board/button.tsx';

/** Stop Tracking a saved flight (removeFlight), or Track Again one that isn't (addFlight). */
export function TrackButton({ flight }: { flight: { id: string; saved: boolean } }) {
  const mode = useMode();
  const client = useQueryClient();
  const change = useMutation({
    mutationFn: async () => {
      await (flight.saved ? removeFlight(mode, flight.id) : addFlight(mode, flight.id));
    },
    onSettled: () => client.invalidateQueries({ queryKey: queryKey('flights', mode) }),
  });
  return (
    <Button
      small
      variant={flight.saved ? 'destructive' : 'bordered'}
      disabled={change.isPending}
      onClick={() => {
        change.mutate();
      }}
    >
      {flight.saved ? 'Stop Tracking' : 'Track Again'}
    </Button>
  );
}
