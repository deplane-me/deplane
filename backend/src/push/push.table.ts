import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { flightLegs } from '../flights/flights.table.js';

// Pushes: the phones to send to (devices), the Live Activities on them
// (live_activities), and what's to be sent (push_outbox), written in the
// same transaction as the flight state they come from and sent by the
// worker (push/sender.service.ts). docs/DESIGN.md, "Pushes".

const instant = () => timestamp({ withTimezone: true });

/**
 * A phone, by the id the app made for itself. It belongs to one data source, the
 * one it last registered in (src/data-source.ts), and only gets that data source's
 * saved flights' pushes.
 */
export const devices = pgTable(
  'devices',
  {
    id: text().primaryKey(),
    dataSource: text().notNull(),
    name: text(),
    /** development (the sandbox) or production: which APNs host its tokens are for. */
    environment: text().notNull(),
    /**
     * The app's bundle id its tokens are for, one of APNS_TOPIC and
     * APNS_TOPICS (push/mode.ts), as the app registered it; null for
     * APNS_TOPIC, which an app that sends none means.
     */
    topic: text(),
    /**
     * Null until notifications are allowed. A relay handle (dh1.…) from an
     * app that knows handles, else the raw hex token (docs/PUSH-CONTRACT.md).
     * Never logged whole.
     */
    apnsToken: text(),
    /** The push-to-start token for the app's FlightAttributes: a handle or hex, as apnsToken. */
    startToken: text(),
    notifications: boolean().notNull(),
    liveActivities: boolean().notNull(),
    /**
     * Off: this server sends the device nothing at all (no alert, no start,
     * no Live Activity update or end), whatever its switches say. The app
     * turns it off on every server but the one it's connected to
     * (SERVERS-CONTRACT.md, "Only the selected server notifies").
     */
    notify: boolean().notNull().default(true),
    /**
     * The API key that registered it (api_keys.id; never the key): only that
     * key may change it (input.ts, ownerAfter). Null for a device registered
     * before devices had owners, or with no key (open access); the next key
     * to write it claims it. No foreign key: keys are revoked, never deleted.
     */
    apiKeyId: uuid(),
    createdAt: instant().notNull().defaultNow(),
    updatedAt: instant().notNull().defaultNow(),
  },
  (table) => [index().on(table.dataSource)],
);

/**
 * This server's key at the push relay (relay/README.md, "Server identity"):
 * one row, made the first time something asks for it (identity.service.ts).
 * An Ed25519 seed: its public key is who this server is to the relay, and
 * the app's handles are bound to it (docs/PUSH-CONTRACT.md), so it's kept
 * in the database, with the data, and never served or logged. Lose it and
 * the relay refuses this server's handles as another's, until the app
 * registers again.
 */
export const pushIdentity = pgTable(
  'push_identity',
  {
    /** Always 1: there is one server. */
    id: smallint().primaryKey().default(1),
    /** The Ed25519 seed's 32 bytes, as hex. */
    secretKey: text().notNull(),
    createdAt: instant().notNull().defaultNow(),
  },
  (table) => [check('push_identity_one_row', sql`${table.id} = 1`)],
);

/**
 * One Live Activity for one flight on one device: there's at most one per
 * pair, ever, so a flight is started once per device. `token` is the
 * activity's update token, once the app reports it; `lastState` the content
 * state last sent (updates go only when it differs). Ended: by the phone
 * (`phone`), at the gate (`arrived`), cancelled, removed, or its token gone.
 */
export const liveActivities = pgTable(
  'live_activities',
  {
    deviceId: text()
      .notNull()
      .references(() => devices.id, { onDelete: 'cascade' }),
    legId: uuid().notNull(),
    dataSource: text().notNull(),
    token: text(),
    lastState: jsonb().$type<Record<string, unknown>>(),
    /** When the backend sent its push-to-start, or the app reported one it started. */
    startedAt: instant().notNull(),
    endedAt: instant(),
    endReason: text(),
    updatedAt: instant().notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.deviceId, table.legId] }),
    index().on(table.dataSource, table.legId),
    foreignKey({
      columns: [table.legId, table.dataSource],
      foreignColumns: [flightLegs.id, flightLegs.dataSource],
    }).onDelete('cascade'),
  ],
);

/**
 * Every push to send, written in the transaction that decided it, then sent
 * by the worker with retries. pending → sent, or dropped (the token was
 * gone), failed (APNs refused it, or it ran out of tries), superseded (a
 * newer state for the same activity went instead) or cancelled (the device
 * moved data source). Done rows are kept a week. A checkin row is
 * the record that the reminder went (outbox.ts, reminded): its window closes
 * days before the row goes. So is a leave row (leave-outbox.ts, leaveStatus).
 */
export const pushOutbox = pgTable(
  'push_outbox',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    dataSource: text().notNull(),
    /** alert, checkin (the check-in reminder, checkin.ts), leave (time to leave for the airport, leave.ts), start, update, redraw (an update with nothing new, to draw the activity again), end or refresh. */
    kind: text().notNull(),
    deviceId: text()
      .notNull()
      .references(() => devices.id, { onDelete: 'cascade' }),
    legId: uuid(),
    /** Which token it goes to: device (alerts), start (push-to-start) or activity. */
    tokenKind: text().notNull(),
    token: text().notNull(),
    environment: text().notNull(),
    pushType: text().notNull(),
    topic: text().notNull(),
    priority: smallint().notNull(),
    collapseId: text(),
    payload: jsonb().notNull(),
    status: text().notNull().default('pending'),
    attempts: integer().notNull().default(0),
    nextAttemptAt: instant().notNull(),
    lastError: text(),
    createdAt: instant().notNull(),
    sentAt: instant(),
  },
  (table) => [
    // A row's send job claims it when it's pending and due (sender.service.ts).
    index()
      .on(table.nextAttemptAt)
      .where(sql`${table.status} = 'pending'`),
    index().on(table.deviceId, table.legId),
  ],
);
