-- An airline is its codes, name and country: the callsign, alliance, phone
-- and website stored so far (a few seeded, some from the provider's
-- /operators) are no longer served, so they're not kept either. The columns
-- stay, nullable, for a server still on the old code during a deploy.
UPDATE "airlines" SET "callsign" = NULL, "alliance" = NULL, "phone" = NULL, "website" = NULL;
--> statement-breakpoint
-- Bahrain International was seeded in Iran's zone (tz-lookup's coarse map),
-- half an hour out; the seed has Asia/Bahrain now (build-reference.ts).
UPDATE "airports" SET "time_zone" = 'Asia/Bahrain' WHERE "icao" = 'OBBI' AND "time_zone" = 'Asia/Tehran';
