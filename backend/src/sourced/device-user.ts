import { sql } from 'drizzle-orm';

// Whose a device is (docs/DESIGN.md, "Users"): the user of the API key that
// registered it (api_key_users), or the owner for a device with no key (open
// access, a sandbox, from before devices had owners) or a key with no user.
// A flight's pushes go only to the devices of the users who saved it.
// Written out whole: Drizzle leaves a lone table's columns unqualified, which
// a subquery would read as its own.

/** A device's user, as a column to select beside `devices` (through the gate's builder). */
export const deviceUser = sql<string>`coalesce(
  (select k.user_id from api_key_users k where k.api_key_id = "devices"."api_key_id"),
  (select o.id from users o where o.role = 'owner'))`;
