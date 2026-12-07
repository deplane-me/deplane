import { queryOptions } from '@tanstack/react-query';

import { graphql } from '@/gql';
import type { CreatePairingMutation } from '@/gql/graphql.ts';

import { request } from './graphql.ts';
import { queryKey } from './keys.ts';

// Pairing a phone (PAIRING-CONTRACT.md): a one-time code from createPairing,
// whether it's been used, and the keys that work, so one can be revoked.
// Keys are the same in every data source, so these always ask live.

export type Pairing = CreatePairingMutation['createPairing'];

const CREATE = graphql(`
  mutation CreatePairing($name: String) {
    createPairing(name: $name) {
      id
      code
      link
      expiresAt
    }
  }
`);

export const createPairing = async (name: string): Promise<Pairing> =>
  (await request(CREATE, { variables: { name: name.trim() === '' ? null : name.trim() } }))
    .createPairing;

const STATUS = graphql(`
  query PairingStatus($id: ID!) {
    pairing(id: $id) {
      id
      expiresAt
      redeemedAt
      deviceName
    }
  }
`);

/** A code's status, asked every 2 s while it's waiting: stops once it's redeemed or expired. */
export const pairingStatus = (pairing: Pairing) =>
  queryOptions({
    queryKey: queryKey('phones', 'live', 'pairing', pairing.id),
    queryFn: async ({ signal }) =>
      (await request(STATUS, { signal, variables: { id: pairing.id } })).pairing,
    refetchInterval: (query) =>
      (query.state.data?.redeemedAt ?? null) !== null || Date.parse(pairing.expiresAt) <= Date.now()
        ? false
        : 2000,
  });

const DEVICES = graphql(`
  query PairedDevices {
    pairedDevices {
      keyId
      name
      createdAt
      lastUsedAt
      current
      paired
    }
  }
`);

/** Every key that works for the API, newest first: phones and API keys (model/phones.ts tells them apart). */
export const pairedDevices = () =>
  queryOptions({
    queryKey: queryKey('phones', 'live', 'devices'),
    queryFn: async ({ signal }) => (await request(DEVICES, { signal })).pairedDevices,
  });

const REVOKE = graphql(`
  mutation RevokePairedDevice($keyId: ID!) {
    revokePairedDevice(keyId: $keyId)
  }
`);

export const revokePairedDevice = async (keyId: string): Promise<boolean> =>
  (await request(REVOKE, { variables: { keyId } })).revokePairedDevice;
