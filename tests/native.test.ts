import { describe, expect, it } from 'vitest';
import { isNativeApp, roomFromAppLink, SITE_URL } from '../src/native';
import { turnEndpoint } from '../src/net/turn';

describe('app links', () => {
  it('reads the room from every link shape the app can be opened with', () => {
    expect(roomFromAppLink('snipefight://join/abcd1234')).toEqual({ room: 'abcd1234', query: '' });
    expect(roomFromAppLink('snipefight://abcd1234')).toEqual({ room: 'abcd1234', query: '' });
    expect(roomFromAppLink('https://snipefight.com/#abcd1234')).toEqual({ room: 'abcd1234', query: '' });
    expect(roomFromAppLink('https://snipefight.com/dev/#abcd1234')).toEqual({ room: 'abcd1234', query: '' });
    expect(roomFromAppLink('snipefight://join/ROOM9?autojoin=Tester&applog')).toEqual({ room: 'room9', query: '?autojoin=Tester&applog' });
  });
  it('ignores links without a room', () => {
    expect(roomFromAppLink('snipefight://join')).toBeNull();
    expect(roomFromAppLink('https://snipefight.com/dev/')).toBeNull();
    expect(roomFromAppLink('not a link')).toBeNull();
  });
  it('is the website outside the app', () => {
    expect(isNativeApp()).toBe(false);
    expect(SITE_URL).toMatch(/^https:\/\/snipefight\.com\/(dev\/)?$/);
  });
  it('asks the real site for TURN credentials inside the app', () => {
    const g = globalThis as { Capacitor?: unknown };
    g.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios' };
    try {
      expect(turnEndpoint({ hostname: 'localhost', search: '', origin: 'capacitor://localhost' })).toBe('https://snipefight.com/api/turn');
    } finally { delete g.Capacitor; }
    expect(turnEndpoint({ hostname: 'localhost', search: '', origin: 'http://localhost:5173' })).toBeNull();
  });
});
