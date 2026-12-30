import { ConfigService } from '@nestjs/config';
import { Context, Query, Resolver } from '@nestjs/graphql';

import type { Env } from '../env.js';
import { FriendSettingsService } from '../invites/friend-settings.js';
import { isPreviewOnly } from '../preview/preview.js';
import { TrialAllowance } from '../trial/allowance.service.js';
import { Users } from '../users/users.service.js';
import type { GraphqlContext } from './loaders.js';
import { UserRole, Viewer } from './models/viewer.js';

/**
 * viewer (added): which key is asking, whose it is, and what they may do, so
 * the app hides what it would only be refused (FORBIDDEN): the owner manages
 * the server; a member (users/member-guard.ts) doesn't, and shares flights
 * only while the owner lets friends share.
 */
@Resolver()
export class ViewerResolver {
  private readonly previewOnly: boolean;

  constructor(
    private readonly users: Users,
    private readonly friendSettings: FriendSettingsService,
    private readonly trials: TrialAllowance,
    config: ConfigService<Env, true>,
  ) {
    this.previewOnly = isPreviewOnly(config);
  }

  @Query(() => Viewer, {
    description: 'Added: who’s asking (the request’s API key and its user), and what they may do.',
  })
  async viewer(@Context() context: GraphqlContext): Promise<Viewer> {
    const owner = context.role === 'owner';
    return {
      keyId: context.apiKeyId,
      id: context.apiKeyId,
      userId: context.userId,
      name: await this.users.nameOf(context.userId),
      role: owner ? UserRole.OWNER : UserRole.MEMBER,
      // Only the owner; and nobody manages a Preview Server through the API (preview/preview.ts).
      canManageServer: owner && !this.previewOnly,
      canShareFlights:
        !this.previewOnly &&
        !context.trial &&
        (owner || (await this.friendSettings.get()).friendsCanShare),
      trial: context.trial ? await this.trials.of(context.dataSource, context.userId) : null,
    };
  }
}
