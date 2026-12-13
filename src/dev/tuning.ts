import GUI from 'lil-gui';
import { config } from '../config';

/** Live tuning panel (press ` to toggle). Every number in config.ts, changeable mid-match. Locked during online matches. */
export function createTuningPanel(locked: () => boolean = () => false) {
  const gui = new GUI({ title: 'Tuning (`)' });
  const groups: Record<string, (keyof typeof config)[]> = {
    Movement: ['walkSpeed', 'sprintSpeed', 'adsSpeed', 'aimInTime', 'accelTime', 'stopTime', 'sprintRampTime', 'gunRaiseTime', 'sprintShotPause', 'sprintHipfire'],
    Roll: ['rollDistance', 'rollInvulnTime', 'rollTime', 'rollCooldown', 'rollEarlyBuffer', 'rollEndSpeedFactor', 'rollTowardCursor', 'kneelWindow', 'rollStale', 'rollStaleMax', 'rollStaleWindow', 'rollStaleDistance', 'rollStaleCooldown'],
    Shooting: ['hipSpreadDeg', 'hipHitTrim', 'hipRange', 'hipMinWidth', 'hipBloom', 'hipSpreadStillDeg', 'hipSpreadSprintDeg', 'hipBloomRecover', 'boltTime', 'kneelChargeTime', 'railWindupTime', 'railWindupLockAim', 'aimShotRadius', 'chargedBeamRadius', 'chargedBoltTime', 'chargedPierce', 'inputBuffer'],
    'Hit feel': ['hitstopFrames', 'chargedHitstopFrames', 'killHitstopFrames', 'knockback', 'hitStunTime', 'invulnTime', 'selfKnockback', 'knockbackTime', 'finalShotSlowmo', 'finalShotSlowmoTime'],
    'Power-ups': ['powerups', 'powerPads', 'padTimers', 'padRestock', 'padMax', 'padCrowd', 'padWarnTime', 'pickupFirstDelay', 'pickupInterval', 'pickupMax', 'pickupLifetime', 'zombieDropChance', 'zombieDropDry', 'pickupRadius', 'pickupScreen', 'pickupReach', 'pickupDepth', 'pickupPadRespawn',
      'phaseCharges', 'phaseDistance', 'phaseSlide', 'phaseTime', 'phaseCooldown', 'railshotShots', 'railshotBeamRadius', 'railTrailTime', 'grenadeShots', 'grenadeRadius', 'grenadeMinRange', 'grenadeRange', 'grenadeFlightTime', 'grenadeFlightPerMeter', 'grenadeBoltTime', 'grenadeKnockback', 'rocketShots', 'rocketSpeed', 'rocketRadius', 'rocketRange', 'rocketShoulderTime', 'rocketBoltTime', 'rocketKnockback', 'rocketBreaks', 'rocketCoverBack', 'rocketShoveRange', 'rocketShove', 'rocketShoveStun', 'rocketShoveCredit',
      'ricochetShots', 'ricochetBounces', 'ricochetRule', 'ricochetBendDeg', 'tripwireShots', 'shieldHits', 'shieldKnockback', 'tripwireSpeed', 'tripwireLifetime', 'tripwireSnap', 'tripwireMax'],
    'Hot streak': ['hotStreak', 'hotKills1', 'hotKills2', 'hotKills3', 'hotSpeed', 'hotRoll', 'hotReload', 'hotDash', 'hotStorm', 'stormFirst', 'stormInterval', 'stormJitter', 'stormDouble', 'stormWarn', 'stormMin', 'stormSpread', 'stormScatter', 'stormRadius', 'stormKnock'],
    Match: ['maxHp', 'chargedDamage', 'roundsToWin', 'respawnTime', 'respawnInvulnTime', 'startShieldTime', 'countdownMove', 'respawnShieldMin', 'respawnMiddle'],
  };
  const ints = new Set(['rollStale', 'rollStaleMax', 'sprintHipfire', 'countdownMove', 'respawnMiddle', 'hotDash', 'hotStorm', 'hotStreak', 'hotKills1', 'hotKills2', 'hotKills3', 'hipBloom', 'powerups', 'phaseCharges', 'pickupMax', 'zombieDropDry', 'railshotShots', 'grenadeShots', 'rocketShots', 'rocketBreaks', 'ricochetShots', 'ricochetBounces', 'ricochetRule', 'tripwireShots', 'shieldHits', 'tripwireSnap', 'tripwireMax', 'rollTowardCursor', 'chargedPierce', 'hitstopFrames', 'chargedHitstopFrames', 'killHitstopFrames', 'maxHp', 'chargedDamage', 'roundsToWin']);
  for (const [name, keys] of Object.entries(groups)) {
    const f = gui.addFolder(name);
    for (const k of keys) {
      const v = config[k] as number;
      const c = f.add(config, k, 0, Math.max(1, v * 3));
      if (ints.has(k)) c.step(1);
    }
    if (name !== 'Shooting') f.close();
  }
  gui.add({ copy: () => navigator.clipboard?.writeText(JSON.stringify(config, null, 2)) }, 'copy').name('Copy values as JSON');
  gui.hide();
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Backquote' && !locked()) gui.show(gui._hidden);
  });
  return gui;
}
