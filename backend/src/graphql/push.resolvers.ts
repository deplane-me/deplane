import { PushResolver } from './push.resolver.js';
import { TestNotificationResolver } from './test-notification.resolver.js';

/** Pushes, and test alerts (resolvers.ts prints them in this order). */
export const PUSH_RESOLVERS = [PushResolver, TestNotificationResolver];
