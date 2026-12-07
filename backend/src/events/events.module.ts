import { Logger, Module, type OnModuleDestroy } from '@nestjs/common';

import { AccessModule } from '../access/access.module.js';
import { AuditTrail } from '../audit/trail.service.js';
import { DatabaseModule } from '../core/database/index.js';
import { IrohModule } from '../iroh/iroh.module.js';
import { IrohService } from '../iroh/iroh.service.js';
import { FlightsAudience } from './audience.js';
import { ChangeFeed, isServerWide, topicsOf } from './change-feed.js';
import { EventsController } from './events.controller.js';

/**
 * GET /api/events (events.controller.ts), and the feed it serves
 * (change-feed.ts), which hears of every event the audit trail writes and
 * of the phone's Iroh connections changing. A change to a flight is told to
 * the users it's about (audience.ts).
 */
@Module({
  imports: [AccessModule, IrohModule, DatabaseModule],
  controllers: [EventsController],
  providers: [ChangeFeed, FlightsAudience],
})
export class EventsModule implements OnModuleDestroy {
  private readonly logger = new Logger('Events');

  constructor(
    private readonly feed: ChangeFeed,
    trail: AuditTrail,
    iroh: IrohService,
    audience: FlightsAudience,
  ) {
    trail.onRecorded((dataSource, kind, about) => {
      const at = isServerWide(kind) ? undefined : dataSource;
      const topics = topicsOf(kind);
      if (!topics.includes('flights')) {
        feed.publish(at, topics);
        return;
      }
      audience.of(dataSource, about).then(
        (to) => {
          feed.publish(at, topics, to);
        },
        (error: unknown) => {
          // Told to everyone rather than no one: a client only reads again.
          this.logger.warn(`Couldn’t tell who a change is about: ${String(error)}`);
          feed.publish(at, topics);
        },
      );
    });
    // `iroh { connections }` is the same in every data source.
    iroh.onConnectionsChanged(() => {
      feed.publish(undefined, ['iroh']);
    });
  }

  // The open streams ended here, as the app starts to stop, and before
  // GraphQL's module stops (graphql.module.ts imports this one after it):
  // Apollo waits up to 10 s for the HTTP server's connections to close.
  onModuleDestroy(): void {
    this.feed.close();
  }
}
