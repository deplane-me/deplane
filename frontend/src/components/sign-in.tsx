import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { Fragment, type ReactNode, useEffect, useState } from 'react';

import { signIn, useAuth } from '@/api/auth.ts';
import { checkKey, redeemCode } from '@/api/sign-in.ts';
import { AppIcon } from '@/components/board/app-icon.tsx';
import { Button } from '@/components/board/button.tsx';
import { Panel } from '@/components/board/panel.tsx';
import { TextField } from '@/components/board/text-field.tsx';
import { GiveToApp } from '@/components/give-to-app.tsx';

// The Sign in page (frontend/DESIGN.md, "Signing in"): shown instead of the
// app when the server wants a key this browser doesn't have (OPEN_ACCESS off,
// the default). A pairing link pasted first (its one-time code traded for a
// key of this browser's own; a bare code still works); or a key pasted.
// Either is kept (api/auth.ts) and the app loads. On a phone, the link can go
// to the Deplane app instead (Open in Deplane).

/** A command to type, on its own line. */
function Command({ children }: { children: string }) {
  return (
    <pre className="m-0 rounded-row bg-raised px-md py-sm font-mono text-code break-all whitespace-pre-wrap text-text">
      {children}
    </pre>
  );
}

/**
 * Where a link comes from, for someone at a new server or a second browser;
 * and, on a phone, the one pasted handed to the app instead (GiveToApp).
 */
function WhereCodesComeFrom({ given }: { given: string }) {
  return (
    <div className="flex flex-col gap-sm text-note text-dim">
      <GiveToApp given={given} />
      <p className="m-0">
        On a new server, the first start prints a pairing link in the server’s log, good for an
        hour:
      </p>
      <Command>docker compose logs deplane</Command>
      <p className="m-0">
        After that, make one in a browser or phone that’s signed in (Phones › Pair a phone), or on
        the server:
      </p>
      <Command>docker compose exec deplane /nodejs/bin/node dist/cli.js pair</Command>
    </div>
  );
}

/** Trying a code or a key; on success it's kept, and everything is asked again with it. */
function useSignIn(withKey: boolean) {
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: (given: string) => (withKey ? checkKey(given) : redeemCode(given)),
    onSuccess: async (key) => {
      signIn(key);
      // Everything asked before was refused: ask again, with the key.
      queryClient.removeQueries();
      await router.invalidate();
    },
  });
}

const CODE_NOTE = 'This browser gets a key of its own, kept here. A link works once.';
const KEY_NOTE =
  'A key with the flights scope (the CLI’s api-keys create). It’s kept in this browser.';

/** The other way in: a key instead of a code, or back. */
function SwitchWay({ withKey, onSwitch }: { withKey: boolean; onSwitch: () => void }) {
  return (
    <Button variant="link" small className="self-start" onClick={onSwitch}>
      {withKey ? 'Paste a pairing link instead' : 'Paste an API key instead'}
    </Button>
  );
}

/** The code (or key) field and Sign In, and the switch between the two. */
function SignInForm() {
  const [withKey, setWithKey] = useState(false);
  const [draft, setDraft] = useState('');
  const attempt = useSignIn(withKey);
  const field = withKey ? 'sign-in-key' : 'sign-in-code';
  return (
    <Panel eyebrow={withKey ? 'Paste an API key' : 'Paste a pairing link'}>
      <p className="m-0 text-note text-dim">{withKey ? KEY_NOTE : CODE_NOTE}</p>
      <form
        className="-mx-lg"
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.trim() !== '') {
            attempt.mutate(draft);
          }
        }}
      >
        <TextField
          key={field}
          id={field}
          label={withKey ? 'API key' : 'Pairing link'}
          type={withKey ? 'password' : 'text'}
          mono
          autoComplete="off"
          placeholder={withKey ? 'sk_…' : 'deplane://pair?code=…'}
          value={draft}
          onValueChange={(value) => {
            setDraft(value);
            attempt.reset();
          }}
          error={attempt.error?.message}
          action={
            <Button variant="prominent" type="submit" disabled={attempt.isPending}>
              {attempt.isPending ? 'Signing In…' : 'Sign In'}
            </Button>
          }
        />
      </form>
      <SwitchWay
        withKey={withKey}
        onSwitch={() => {
          setWithKey(!withKey);
          setDraft('');
          attempt.reset();
        }}
      />
      {withKey ? null : <WhereCodesComeFrom given={draft} />}
    </Panel>
  );
}

function SignIn() {
  useEffect(() => {
    document.title = 'Sign in · Deplane Server';
  }, []);
  return (
    <main className="flex min-h-dvh items-start justify-center bg-bg px-md py-[10vh] text-text">
      <div className="flex w-full max-w-[460px] flex-col gap-lg">
        <div className="flex items-center gap-md">
          <AppIcon size={40} />
          <div>
            <p className="m-0 text-note text-dim">Deplane Server</p>
            <h1 className="m-0 text-headline">Sign in</h1>
          </div>
        </div>
        <SignInForm />
      </div>
    </main>
  );
}

/**
 * The app, or the Sign in page when the server refused what this browser
 * sent (no key, or one that stopped working). A new key (signed in or out)
 * mounts the app afresh, so its live connection opens with it.
 */
export function SignInGate({ children }: { children: ReactNode }) {
  const auth = useAuth();
  if (auth.needsSignIn) {
    return <SignIn />;
  }
  return <Fragment key={auth.key ?? ''}>{children}</Fragment>;
}
