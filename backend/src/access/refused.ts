/** Why a request was turned away: no key (or a wrong one), or a key without the scope. */
export class AccessRefused extends Error {
  constructor(
    readonly reason: 'unauthenticated' | 'forbidden',
    message: string,
  ) {
    super(message);
  }
}
