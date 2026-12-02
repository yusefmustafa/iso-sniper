import { describe, expect, it } from 'vitest';
import { pickNext } from '../src/input/menuNav';

const rect = (left: number, top: number, w: number, h: number) =>
  ({ left, top, width: w, height: h, right: left + w, bottom: top + h, x: left, y: top }) as DOMRect;
const el = (name: string) => ({ name }) as unknown as HTMLElement;

describe('controller menu navigation (pickNext)', () => {
  // The phone-landscape front screen: Create | Join with code | Practice in one row, Controls and Settings below.
  const create = el('create'), join = el('join'), practice = el('practice'), controls = el('controls'), settings = el('settings'), name = el('name');
  const items = [
    { el: name, r: rect(100, 40, 400, 44) },
    { el: create, r: rect(20, 120, 200, 44) },
    { el: join, r: rect(230, 120, 150, 44) },
    { el: practice, r: rect(390, 120, 150, 44) },
    { el: controls, r: rect(220, 180, 80, 44) },
    { el: settings, r: rect(310, 180, 80, 44) },
  ];
  const from = (e: HTMLElement) => items.find((i) => i.el === e)!.r;
  const others = (e: HTMLElement) => items.filter((i) => i.el !== e);

  it('moves along a row', () => {
    expect(pickNext(from(create), 'right', others(create))).toBe(join);
    expect(pickNext(from(join), 'right', others(join))).toBe(practice);
    expect(pickNext(from(practice), 'left', others(practice))).toBe(join);
  });
  it('moves down to the nearest thing under it', () => {
    expect(pickNext(from(join), 'down', others(join))).toBe(controls);
    expect(pickNext(from(practice), 'down', others(practice))).toBe(settings);
    expect(pickNext(from(name), 'down', others(name))).toBe(join);
  });
  it('goes up to the name box', () => {
    expect(pickNext(from(settings), 'up', others(settings))).toBe(join);
    expect(pickNext(from(join), 'up', others(join))).toBe(name);
  });
  it('stays put at an edge', () => {
    expect(pickNext(from(practice), 'right', others(practice))).toBeNull();
    expect(pickNext(from(name), 'up', others(name))).toBeNull();
  });
});
