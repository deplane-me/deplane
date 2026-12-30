import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

import { clientIp, clientIpHeader } from './client-ip.js';
import type { Env } from './env.js';

/* oxlint-disable typescript/no-unsafe-type-assertion -- a stand-in with only what clientIp reads */
const req = (headers: Record<string, string>) =>
  ({ headers, socket: { remoteAddress: '10.0.0.9' } }) as unknown as Request;

const header = (env: Partial<Env>) => clientIpHeader(new ConfigService<Env, true>(env));

describe('the client’s address', () => {
  it('is the trusted header’s first, else the connection’s', () => {
    const forwarded = req({ 'cf-connecting-ip': '203.0.113.7, 10.0.0.1' });
    expect(clientIp(forwarded, 'cf-connecting-ip')).toBe('203.0.113.7');
    expect(clientIp(req({}), 'cf-connecting-ip')).toBe('10.0.0.9');
  });

  it('believes no header that isn’t configured', () => {
    expect(clientIp(req({ 'cf-connecting-ip': '203.0.113.7' }), header({}))).toBe('10.0.0.9');
  });

  it('takes the header from CLIENT_IP_HEADER, or its older name', () => {
    expect(header({ PREVIEW_CLIENT_IP_HEADER: 'x-old' })).toBe('x-old');
    expect(header({ PREVIEW_CLIENT_IP_HEADER: 'x-old', CLIENT_IP_HEADER: 'x-new' })).toBe('x-new');
  });
});
