import { Inject, Injectable } from '@nestjs/common';

import { Clock } from '../clock.js';
import type { DataSource } from '../data-source.js';
import { departureOf } from '../providers/observation.js';
import { hours } from '../time.js';
import { type ConditionsRow, LiveService, type Notice } from './live.service.js';
import { finishedAt, isFinished } from './phase.js';
import { POLL_SCHEDULE, type PollSchedule } from './poll-schedule.js';
import { bySchedule, type FlightRecord, FlightStore } from './store.js';

const FINISHED_SHOWN_MS = hours(24);

/** A user's saved flights in a data source: those still to finish (or finished in the last day), and the log. */
@Injectable()
export class MyFlightsService {
  constructor(
    private readonly clock: Clock,
    private readonly store: FlightStore,
    private readonly live: LiveService,
    @Inject(POLL_SCHEDULE) private readonly schedule: PollSchedule,
  ) {}

  /**
   * `generatedAt` is the real time as it starts reading, so a copy the app
   * keeps is never older than it says; `conditions` are the airports of
   * `flights`, as airportConditions answers them.
   */
  async myFlights(
    dataSource: DataSource,
    userId: string,
  ): Promise<{
    flights: FlightRecord[];
    past: FlightRecord[];
    notices: Notice[];
    conditions: ConditionsRow[];
    generatedAt: Date;
  }> {
    const generatedAt = this.clock.now();
    const records = await this.store.records(
      dataSource,
      await this.store.savedLegIds(dataSource, userId),
    );
    const at = this.clock.at(dataSource);
    const now = at.getTime();
    const over = (record: FlightRecord) => {
      if (!isFinished(record.phase, record.times, at, this.schedule)) {
        return false;
      }
      const ended = finishedAt(record.times) ?? departureOf(record.times);
      return ended === null || ended.getTime() < now - FINISHED_SHOWN_MS;
    };
    const flights = records.filter((record) => !over(record)).toSorted(bySchedule);
    const past = records.filter((record) => over(record)).toSorted((a, b) => bySchedule(b, a));
    const airports = [
      ...new Set(flights.flatMap((record) => [record.originIcao, record.destinationIcao])),
    ];
    return {
      flights,
      past,
      notices: await this.live.notices(dataSource, airports),
      conditions: await this.live.conditions(dataSource, airports),
      generatedAt,
    };
  }
}
