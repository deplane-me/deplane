import { ConfigService } from '@nestjs/config';

import type { Env } from '../../src/env.js';
import type { TestApp } from './app.js';

/** One setting as it would be had the server started with it, until vi.restoreAllMocks(). */
export function setting(t: TestApp, name: keyof Env, value: string): void {
  const config = t.app.get<ConfigService<Env, true>>(ConfigService);
  const get = config.get.bind(config);
  vi.spyOn(config, 'get').mockImplementation((asked: string, ...rest: unknown[]): unknown =>
    asked === name ? value : Reflect.apply(get, config, [asked, ...rest]),
  );
}
