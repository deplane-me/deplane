import { RouteLine } from '@/components/board/route-line.tsx';
import { RouteMap } from '@/components/board/route-map.tsx';
import { routeLabel } from '@/components/board/rules.ts';
import { type FlightDetailLike, mapPoints, milesLine } from '@/model/flight-detail.ts';
import { flown } from '@/model/flights.ts';

/**
 * How far along it is (the miles flown and to go over the route line), then
 * the map: none when an airport's coordinates aren't known.
 */
export function FlightMap({
  flight,
  from,
  to,
}: {
  flight: FlightDetailLike;
  from: string;
  to: string;
}) {
  const share = flown(flight);
  const miles = milesLine(flight, share);
  const points = mapPoints(flight, share);
  return (
    <>
      {share > 0 ? (
        <div className="flex flex-col gap-1.5">
          {miles === null ? null : (
            <div className="flex justify-between font-mono text-note text-dim">
              <span>{miles.flown}</span>
              <span>{miles.toGo}</span>
            </div>
          )}
          <RouteLine from={from} to={to} progress={share} />
        </div>
      ) : null}
      {points === null ? null : (
        <RouteMap
          from={{ code: from, at: points.from }}
          to={{ code: to, at: points.to }}
          plane={points.plane}
          share={share}
          label={`Map: ${routeLabel(from, to, share > 0 ? share : undefined)}`}
          className="h-[220px] min-[840px]:h-[300px]"
        />
      )}
    </>
  );
}
