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
    expect(parseCode('abcdefgo')).toBeNull(); // o is not in the alphabet
    expect(parseCode('')).toBeNull();
  });
  it('round-trips a new code through its display form', () => {
    const c = newRoomId();
    expect(formatCode(c)).toMatch(/^[A-Z2-9]{4} [A-Z2-9]{4}$/);
    expect(parseCode(formatCode(c))).toBe(c);
  });
});
