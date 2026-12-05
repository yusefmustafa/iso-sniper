import { config } from '../src/config';

// Most tests raise Aim for a tick or two and fire, written before the Aim settle (2026-12-05).
// They run with the old instant Aim; tests/aimSettle.test.ts covers the settle on its own config.
config.aimInTime = 0;
