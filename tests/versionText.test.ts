import { describe, expect, it } from 'vitest';
import { versionMismatchText } from '../src/net/lobby';

describe('version mismatch text', () => {
  it('tells app players to update the app, web players to reload', () => {
    expect(versionMismatchText(true, true)).toMatch(/Update the app/);
    expect(versionMismatchText(true, false)).toMatch(/Reload the page/);
    expect(versionMismatchText(false, true)).toMatch(/older version/);
    expect(versionMismatchText(true, true)).not.toMatch(/reload/i);
  });
});
