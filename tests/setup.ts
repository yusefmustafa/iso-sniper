import { config } from '../src/config';

// Most tests raise Aim for a tick or two and fire, written before the Aim settle (2026-12-05).
// They run with the old instant Aim; tests/aimSettle.test.ts covers the settle on its own config.
config.aimInTime = 0;
// Same for the shield at GO (2026-12-05): older tests shoot right as the 3-2-1 ends.
// tests/startShield.test.ts covers it on its own config.
config.startShieldTime = 0;
config.countdownMove = 0; // and the 3-2-1 freeze (tests/startShield.test.ts covers moving in it)
config.respawnShieldMin = 0; // and any shot ending the respawn shield at once (tests/startShield.test.ts covers the 1 s minimum)
