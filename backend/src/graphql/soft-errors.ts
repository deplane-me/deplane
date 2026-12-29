import type { ApolloServerPlugin } from '@apollo/server';

import type { GraphqlContext } from './loaders.js';

/**
 * A field's soft errors (GraphqlContext.softErrors) added to the answer's
 * `errors`, beside its data: so a mutation can answer false and say why
 * (sendTestNotification, as iOS 1.0 reads it: docs/api-versioning.md).
 */
export const softErrors: ApolloServerPlugin<Partial<GraphqlContext>> = {
  requestDidStart() {
    return Promise.resolve({
      willSendResponse({ response, contextValue }) {
        const extra = contextValue.softErrors ?? [];
        if (extra.length > 0 && response.body.kind === 'single') {
          const result = response.body.singleResult;
          result.errors = [...(result.errors ?? []), ...extra];
        }
        return Promise.resolve();
      },
    });
  },
};
