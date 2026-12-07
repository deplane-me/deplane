import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { isUnauthorized } from './api/graphql.ts';
import { makeRouter } from './router.tsx';
import { applyTheme, savedTheme } from './theme.ts';

import './index.css';

applyTheme(savedTheme());

// A refused key isn't tried again: the Sign in page shows (api/auth.ts).
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: (failures, error) => !isUnauthorized(error) && failures < 3 },
  },
});
const router = makeRouter(queryClient);
const root = document.querySelector('#root');
if (root === null) {
  throw new Error('index.html has no #root');
}

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
