import { Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';

import type { Notice as NoticeRecord } from '../flights/live.service.js';
import type { GraphqlContext } from './loaders.js';
import { Notice } from './models/lists.js';
import { Airport } from './models/reference.js';
import { airportOf } from './views.js';

/** A delay notice's airport. */
@Resolver(() => Notice)
export class NoticeResolver {
  @ResolveField(() => Airport)
  async airport(@Parent() notice: NoticeRecord, @Context() context: GraphqlContext) {
    return airportOf(await context.loaders.airport.load(notice.airportIcao), notice.airportIcao);
  }
}
