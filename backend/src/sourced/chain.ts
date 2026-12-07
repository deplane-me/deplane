// The proxy the gate builds on (sourced.ts): a Drizzle builder as it is, but
// with some of its methods' arguments rewritten first, and the same proxy
// handed back wherever the builder hands back itself, so a chain stays behind
// it to the end. Drizzle's builders are mutable (`where` sets the query's
// condition and returns the builder), which is what lets the gate set its own
// condition up front and fold the caller's into it later.

/** A method's call, with its arguments as the caller gave them, and the call itself to make. */
export type Hook = (args: unknown[], call: (args: unknown[]) => unknown) => unknown;

/** `target` behind a proxy: each hooked method rewrites its call; everything else goes straight through. */
export function chain<T extends object>(
  target: T,
  hooks: Readonly<Partial<Record<string, Hook>>>,
): T {
  const proxy: T = new Proxy(target, {
    get(object, property) {
      const value: unknown = Reflect.get(object, property);
      // Drizzle's `is()` reads the builder's constructor: that stays itself.
      if (
        typeof value !== 'function' ||
        typeof property !== 'string' ||
        property === 'constructor'
      ) {
        return value;
      }
      const call = (args: unknown[]): unknown => {
        const result: unknown = Reflect.apply(value, object, args);
        return result === object ? proxy : result;
      };
      const hook = hooks[property];
      return (...args: unknown[]) => (hook === undefined ? call(args) : hook(args, call));
    },
  });
  return proxy;
}

/** Calls `target`'s method `name` (the builder itself, not through a proxy). */
export function callMethod(target: object, name: string, args: unknown[]): unknown {
  const method: unknown = Reflect.get(target, name);
  if (typeof method !== 'function') {
    throw new TypeError(`The data-source gate expected a query builder with ${name}().`);
  }
  return Reflect.apply(method, target, args);
}

/** `value`, if it's an object (a builder a method returned); throws otherwise. */
export function objectOf(value: unknown): object {
  if (typeof value !== 'object' || value === null) {
    throw new TypeError('The data-source gate expected a query builder.');
  }
  return value;
}
