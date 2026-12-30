import { Clock } from '../clock.js';
import { Sandboxes } from './sandbox.js';
import { SandboxSeen } from './seen.js';

/** What Sandboxes needs, for a module that provides it (access/access.module.ts). */
export const SANDBOX_PROVIDERS = [Sandboxes, SandboxSeen, Clock];
