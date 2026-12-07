// import-in-the-middle ships types for register-hooks, but as .d.ts beside an
// .mjs file, which TypeScript doesn't pair up. This is the part tracing.ts uses.
declare module 'import-in-the-middle/register-hooks.mjs' {
  export function register(options?: {
    include?: (string | RegExp)[];
    exclude?: (string | RegExp)[];
  }): void;
}
