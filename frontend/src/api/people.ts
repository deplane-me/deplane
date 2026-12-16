import { queryOptions } from '@tanstack/react-query';

import { graphql } from '@/gql';
import type {
  CreateInviteMutation,
  FriendSettingsInput,
  InvitesQuery,
  PeopleQuery,
} from '@/gql/graphql.ts';

import { request } from './graphql.ts';
import { queryKey } from './keys.ts';

// People (docs/api.md, "Users" and "Invites"; the owner's only): the
// server's users, its invites and flight shares with who redeemed each, and
// the friends' settings; inviting a friend, revoking an invite, removing a
// member. The same in every data source, so these always ask live. The
// server's invite.* and user.* events publish `phones`, so they're keyed
// under it: a friend joining shows at once.

export type Person = PeopleQuery['users'][number];
export type Invite = InvitesQuery['invites'][number];
export type CreatedInvite = CreateInviteMutation['createInvite'];

const PEOPLE = graphql(`
  query People {
    users {
      id
      name
      role
      createdAt
      removedAt
      deviceCount
    }
  }
`);

/** Everyone on the server, the owner first, removed members too. */
export const people = () =>
  queryOptions({
    queryKey: queryKey('phones', 'live', 'people'),
    queryFn: async ({ signal }) => (await request(PEOPLE, { signal })).users,
  });

const INVITES = graphql(`
  query Invites {
    invites {
      id
      kind
      name
      flightId
      createdBy {
        name
      }
      createdAt
      expiresAt
      revokedAt
      maxUses
      uses
      open
      redemptions {
        user {
          name
        }
        redeemedAt
        newUser
      }
    }
  }
`);

/** Every invite and flight share, newest first, open or not, with who redeemed each. */
export const invites = () =>
  queryOptions({
    queryKey: queryKey('phones', 'live', 'invites'),
    queryFn: async ({ signal }) => (await request(INVITES, { signal })).invites,
  });

const FRIEND_SETTINGS = graphql(`
  query FriendSettings {
    friendSettings {
      friendsCanShare
      shareMaxUses
      memberMonthlyCapUsd
    }
  }
`);

/** Whether friends may share their flights, and how many new accounts one share may make. */
export const friendSettings = () =>
  queryOptions({
    queryKey: queryKey('phones', 'live', 'friend-settings'),
    queryFn: async ({ signal }) => (await request(FRIEND_SETTINGS, { signal })).friendSettings,
  });

const CREATE_INVITE = graphql(`
  mutation CreateInvite($name: String) {
    createInvite(name: $name) {
      id
      code
      link
      shareUrl
      expiresAt
    }
  }
`);

/** An invite for a friend (7 days, once): `shareUrl` to send, `link` for the QR code. */
export const createInvite = async (name: string): Promise<CreatedInvite> =>
  (
    await request(CREATE_INVITE, {
      variables: { name: name.trim() === '' ? null : name.trim() },
    })
  ).createInvite;

const REVOKE_INVITE = graphql(`
  mutation RevokeInvite($id: ID!) {
    revokeInvite(id: $id)
  }
`);

/** Ends an invite or flight share now (a share's followers stop following). */
export const revokeInvite = async (id: string): Promise<boolean> =>
  (await request(REVOKE_INVITE, { variables: { id } })).revokeInvite;

const REMOVE_USER = graphql(`
  mutation RemoveUser($id: ID!) {
    removeUser(id: $id)
  }
`);

/** Removes a member for good: keys, devices, flights and shares. */
export const removeUser = async (id: string): Promise<boolean> =>
  (await request(REMOVE_USER, { variables: { id } })).removeUser;

const SET_FRIEND_SETTINGS = graphql(`
  mutation SetFriendSettings($input: FriendSettingsInput!) {
    setFriendSettings(input: $input) {
      friendsCanShare
      shareMaxUses
      memberMonthlyCapUsd
    }
  }
`);

/** Changes the friends' settings; what's left out stays. */
export const setFriendSettings = async (input: FriendSettingsInput) =>
  (await request(SET_FRIEND_SETTINGS, { variables: { input } })).setFriendSettings;
