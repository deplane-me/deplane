import { FollowersResolver } from './followers.resolver.js';
import { PairingResolver } from './pairing.resolver.js';
import { PeopleResolver } from './people.resolver.js';
import { ViewerResolver } from './viewer.resolver.js';

/** Pairing, who's asking, and the people on the server and friends' flights (extras.resolvers.ts prints them in this order). */
export const PEOPLE_RESOLVERS = [
  PairingResolver,
  ViewerResolver,
  PeopleResolver,
  FollowersResolver,
];
