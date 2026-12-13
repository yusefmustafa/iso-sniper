import type { ControlScheme } from '../render/hud';

/** The player's actions, as player-facing text names them. */
export type Action = 'move' | 'look' | 'aim' | 'shoot' | 'sprint' | 'roll';

const NAME: Record<Action, string> = { move: 'MOVE', look: 'LOOK', aim: 'AIM', shoot: 'SHOOT', sprint: 'SPRINT', roll: 'ROLL' };
/** What each action is on mouse + keyboard and on a controller (dev 2026-12-11: Aim LT, Shoot RT, Sprint L3). */
const BOUND: Record<Exclude<ControlScheme, 'touch'>, Record<Action, string>> = {
  kbm: { move: 'WASD', look: 'Mouse', aim: 'Right Click', shoot: 'Left Click', sprint: 'Shift', roll: 'Space' },
  pad: { move: 'Left Stick', look: 'Right Stick', aim: 'LT', shoot: 'RT', sprint: 'L3', roll: 'A' },
};

/**
 * How player-facing text names a control (yusef 2026-12-13): the action in caps, then what it's bound to on
 * the device in use, "AIM (Right Click)", "AIM (LT)". On touch just "AIM": that's what the on-screen button says.
 */
export function controlLabel(action: Action, scheme: ControlScheme): string {
  return scheme === 'touch' ? NAME[action] : `${NAME[action]} (${BOUND[scheme][action]})`;
}

/** Text written once for every device: `c('aim')` names the control, `s` is the device, for wording only touch needs. */
export function perScheme(f: (c: (a: Action) => string, s: ControlScheme) => string): Record<ControlScheme, string> {
  const one = (s: ControlScheme) => f((a) => controlLabel(a, s), s);
  return { kbm: one('kbm'), pad: one('pad'), touch: one('touch') };
}
