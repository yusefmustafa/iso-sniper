import { describe, expect, it } from 'vitest';
import { formatCode, newRoomId, parseCode } from '../src/net/roomCode';

describe('join codes', () => {
  it('reads a code however it is typed', () => {
    expect(parseCode('abcd efgh')).toBe('abcdefgh');
    expect(parseCode('ABCD-EFGH')).toBe('abcdefgh');
    expect(parseCode('  AbCdEfGh ')).toBe('abcdefgh');
    expect(parseCode('https://snipefight.com/#abcdefgh')).toBe('abcdefgh');
    expect(parseCode('Bob challenged you to a Snipefight. Join: https://snipefight.com/dev/#ABCDEFGH')).toBe('abcdefgh');
  });
  it('rejects codes that cannot exist', () => {
    expect(parseCode('abc')).toBeNull();
    expect(parseCode('1234567')).toBeNull(); // too short
    expect(parseCode('123456789')).toBeNull(); // too long
    expect(parseCode('1234567o')).toBeNull(); // mixed with a letter code's missing letters
    expect(parseCode('abcdefgo')).toBeNull(); // o is not in the alphabet
    expect(parseCode('')).toBeNull();
  });
  it('reads number codes however they are typed', () => {
    expect(parseCode('1234 5678')).toBe('12345678');
    expect(parseCode('1234-5678')).toBe('12345678');
    expect(parseCode(' 01234567 ')).toBe('01234567'); // a leading 0 stays
    expect(parseCode('https://snipefight.com/#09876543')).toBe('09876543');
  });
  it('makes new rooms as 8 digits that round-trip through the display form', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const c = newRoomId();
      expect(c).toMatch(/^[0-9]{8}$/);
      expect(formatCode(c)).toMatch(/^[0-9]{4} [0-9]{4}$/);
      expect(parseCode(formatCode(c))).toBe(c);
      seen.add(c);
    }
    expect(seen.size).toBe(2000);
  });
});
