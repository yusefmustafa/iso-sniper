import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { loopbackMesh } from '../src/net/mesh';
import { BOT_NAMES, FULL_MESSAGE, MatchLobby, type LobbyState, type MatchSetup } from '../src/net/lobby';
import { nameError, sameName } from '../src/net/names';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function room(names: string[]) {
  const net = loopbackMesh(names.length, { latencyMs: 40 });
  const st: (LobbyState | null)[] = names.map(() => null);
  const started: (MatchSetup | null)[] = names.map(() => null);
  const errors: string[] = [];
  const lobbies = names.map((name, i) => new MatchLobby(net.meshes[i], { creator: i === 0, name, config: { ...config } }, {
    onState: (s) => { st[i] = s; }, onStart: (s) => { started[i] = s; }, onError: (e) => { errors.push(e); },
  }));
  const run = (ms = 600) => { for (let t = 0; t < ms; t += 20) { net.advance(20); vi.advanceTimersByTime(20); } };
  return { lobbies, st, started, run, errors, net };
}

function pair(hostName: string, guestName: string) {
  const r = room([hostName, guestName]);
  return { ...r, host: r.lobbies[0], guest: r.lobbies[1] };
}

const namesOf = (s: LobbyState | null) => s!.slots.map((x) => x?.name ?? null);

describe('names', () => {
  it('rejects emoji, too short and too long, allows letters in any language', () => {
    expect(nameError('Yu😀')).not.toBeNull();
    expect(nameError('a')).not.toBeNull();
    expect(nameError('x'.repeat(17))).not.toBeNull();
    expect(nameError('José-Ångström')).toBeNull();
    expect(nameError('  Blue   Hawk ')).toBeNull();
    expect(nameError('<b>hi</b>')).not.toBeNull();
    expect(sameName('Yusef', ' yusef ')).toBe(true);
  });
});

describe('lobby', () => {
  it('syncs names, the host starts once the guest is ready, same seed on both peers', () => {
    const { host, guest, st, started, run } = pair('Yusef', 'Rival');
    run();
    expect(namesOf(st[0])).toEqual(['Yusef', 'Rival', null, null, null, null]);
    expect(namesOf(st[1])).toEqual(['Yusef', 'Rival', null, null, null, null]);
    host.start();
    run();
    expect(started[0]).toBeNull(); // the guest isn't ready yet
    expect(host.canStart).toBe(false);
    guest.setReady(true);
    run();
    expect(st[1]!.slots.slice(0, 2).map((x) => x!.ready)).toEqual([true, true]); // the host counts as always ready
    expect(host.canStart).toBe(true);
    host.start();
    run();
    expect(started[0]!.local).toBe(0);
    expect(started[1]!.local).toBe(1);
    expect(started[1]!.seed).toBe(started[0]!.seed);
    expect(started[1]!.slots.map((x) => x.name)).toEqual(['Yusef', 'Rival']);
    expect(started[1]!.host).toBe(started[0]!.self);
  });

  it('refuses a guest name the host already uses, then accepts a new one', () => {
    const { guest, st, run } = pair('Yusef', 'YUSEF');
    run();
    expect(st[1]!.nameTaken).toBe(true);
    expect(st[0]!.slots[1]!.name).toBe('');
    guest.rename('Blue');
    run();
    expect(st[0]!.slots[1]!.name).toBe('Blue');
    expect(st[1]!.nameTaken).toBe(false);
  });

  it('six players: seats fill in join order, a seventh is turned away, start waits for everyone', () => {
    const all7 = ['Host', 'Ann', 'Bo', 'Cy', 'Dee', 'Eve', 'Fay'];
    const { lobbies, st, started, run, errors } = room(all7);
    run();
    expect(errors).toEqual([FULL_MESSAGE]);
    const seated = st[0]!.slots.map((x) => x!.name);
    expect(seated[0]).toBe('Host');
    const guests = [1, 2, 3, 4, 5, 6].filter((i) => seated.includes(all7[i]));
    expect(guests.length).toBe(5);
    for (const g of guests.slice(0, 4)) lobbies[g].setReady(true);
    run();
    expect(lobbies[0].canStart).toBe(false);
    lobbies[guests[4]].setReady(true);
    run();
    expect(lobbies[0].canStart).toBe(true);
    lobbies[0].start();
    run();
    const all = [0, ...guests].map((i) => started[i]!);
    expect(new Set(all.map((s) => s.seed)).size).toBe(1);
    expect(all.map((s) => s.local).sort()).toEqual([0, 1, 2, 3, 4, 5]);
    for (const s of all) expect(s.slots.length).toBe(6);
  });

  it('the host fills seats with bots and plays them', () => {
    const { lobbies, st, started, run } = room(['Host', 'Ann']);
    run();
    lobbies[0].addBot('hard');
    lobbies[0].addBot('easy');
    run();
    const [b1, b2] = namesOf(st[1]).slice(2, 4) as string[];
    expect(BOT_NAMES).toContain(b1);
    expect(BOT_NAMES).toContain(b2);
    expect(b1).not.toBe(b2);
    expect(namesOf(st[1])).toEqual(['Host', 'Ann', b1, b2, null, null]);
    lobbies[0].removeBot(2);
    run();
    expect(namesOf(st[1])).toEqual(['Host', 'Ann', b2, null, null, null]);
    lobbies[1].setReady(true);
    run();
    lobbies[0].start();
    run();
    const slots = started[1]!.slots;
    expect(slots.map((s) => s.bot)).toEqual([null, null, 'easy']);
    expect(slots[2].owner).toBe(started[0]!.self);
  });

  it('a host alone with a bot can start right away', () => {
    const { lobbies, started, run } = room(['Host']);
    lobbies[0].addBot('normal');
    run();
    expect(lobbies[0].canStart).toBe(true);
    lobbies[0].start();
    run();
    expect(started[0]!.slots.length).toBe(2);
  });
});

describe('teams', () => {
  it('deals seats into teams, lets a guest switch, and the start carries every slot\'s team', () => {
    const { lobbies, st, started, run } = room(['Host', 'Ann', 'Bo']);
    run();
    lobbies[0].setRules({ mode: 'blitz', hp: 3, minutes: 1, map: 'range', teams: 2 });
    run();
    const teams = (s: LobbyState | null) => s!.slots.filter(Boolean).map((x) => x!.team);
    expect(teams(st[0])).toEqual([0, 1, 0]);
    expect(teams(st[2])).toEqual([0, 1, 0]); // guests see the teams
    lobbies[2].setTeam(2, 2); // Bo scrolls to Green
    run();
    expect(teams(st[0])).toEqual([0, 1, 2]);
    lobbies[2].setTeam(2, 1); // then Blue
    run();
    expect(teams(st[1])).toEqual([0, 1, 1]);
    lobbies[1].setTeam(2, 0); // Ann can't move Bo
    run();
    expect(teams(st[0])).toEqual([0, 1, 1]);
    lobbies[0].addBot('easy'); // a new seat joins the smaller team
    run();
    expect(teams(st[0])).toEqual([0, 1, 1, 0]);
    lobbies[1].setReady(true); lobbies[2].setReady(true);
    run();
    lobbies[0].start();
    run();
    expect(started[1]!.rules.teams).toBe(3); // Teams on
    expect(started[1]!.rules.team).toEqual([0, 1, 1, 0]);
    lobbies[0].close();
  });

  it('needs two teams with players on them to start, and free-for-all clears the teams', () => {
    const { lobbies, st, run } = room(['Host']);
    lobbies[0].setRules({ mode: 'hp', hp: 3, minutes: 1, map: 'range', teams: 3 });
    lobbies[0].addBot('easy');
    run();
    expect(lobbies[0].canStart).toBe(true);
    lobbies[0].setTeam(1, 0);
    run();
    expect(lobbies[0].canStart).toBe(false); // everyone on Red
    lobbies[0].setRules({ mode: 'hp', hp: 3, minutes: 1, map: 'range' });
    run();
    expect(st[0]!.slots[1]!.team).toBeUndefined();
    expect(lobbies[0].canStart).toBe(true);
  });
});

describe('player colors', () => {
  it('each player gets a different color, can take a free one, and the match starts with them', () => {
    const { lobbies: [host, a, b], st, started, run } = room(['Yusef', 'Ann', 'Bob']);
    run();
    const colors = (s: LobbyState | null) => s!.slots.filter(Boolean).map((x) => x!.color);
    expect(colors(st[0])).toEqual([0, 1, 2]);
    a.setColor(0); // the host's: refused
    run();
    expect(colors(st[1])).toEqual([0, 1, 2]);
    a.setColor(5);
    run();
    host.setColor(1); // Ann's old color, now free
    run();
    expect(colors(st[2])).toEqual([1, 5, 2]);
    host.addBot('normal');
    run();
    expect(colors(st[0])).toEqual([1, 5, 2, 3]); // the bot gets its seat's color while it's free
    a.setReady(true); b.setReady(true);
    run();
    host.start();
    run();
    expect(started[2]!.slots.map((x) => x.color)).toEqual([1, 5, 2, 3]);
  });
});

describe('match rules', () => {
  it('guests see the host\'s rules, only the host can change them, and the start carries them', () => {
    const { host, guest, st, started, run } = pair('Yusef', 'Rival');
    run();
    expect(st[1]!.rules).toEqual({ mode: 'blitz', hp: 3, minutes: 1.25, map: 'range' }); // Blitz by default
    host.setRules({ mode: 'hp', hp: 5, minutes: 4, map: 'west' });
    run();
    expect(st[1]!.rules).toEqual({ mode: 'hp', hp: 5, minutes: 4, map: 'west' });
    host.setRules({ mode: 'blitz', hp: 7, minutes: 99 }); // out of range: cleaned up
    run();
    expect(st[1]!.rules).toEqual({ mode: 'blitz', hp: 3, minutes: 10, map: 'range' });
    guest.setRules({ mode: 'hp', hp: 1, minutes: 1 }); // ignored
    run();
    expect(st[0]!.rules.mode).toBe('blitz');
    guest.setReady(true);
    run();
    host.start();
    run();
    expect(started[0]!.rules).toEqual({ mode: 'blitz', hp: 3, minutes: 10, map: 'range', vote: true }); // a room's Blitz votes on its first map too
    expect(started[1]!.rules).toEqual(started[0]!.rules);
  });
});

describe('player skins', () => {
  it('everyone sees each other\'s skin, two players can wear the same one, junk is the default, the start carries them', () => {
    const { lobbies: [host, a, b], st, started, run, net } = room(['Yusef', 'Ann', 'Bob']);
    run();
    const skins = (s: LobbyState | null) => s!.slots.filter(Boolean).map((x) => x!.skin);
    expect(skins(st[2])).toEqual(['raptor', 'raptor', 'raptor']);
    host.setSkin('santa');
    a.setSkin('wizard');
    b.setSkin('wizard'); // skins aren't exclusive
    run();
    expect(skins(st[1])).toEqual(['santa', 'wizard', 'wizard']);
    a.setSkin('not-a-skin'); // ignored
    net.meshes[2].sendReliable(net.meshes[0].selfId, { t: 'skin', skin: '<img>' }); // refused by the host
    run();
    expect(skins(st[2])).toEqual(['santa', 'wizard', 'wizard']);
    host.addBot('normal');
    a.setReady(true); b.setReady(true);
    run();
    host.start();
    run();
    expect(started[1]!.slots.map((x) => x.skin)).toEqual(['santa', 'wizard', 'wizard', 'raptor']);
  });
});
