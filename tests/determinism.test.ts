import { describe, expect, it } from 'vitest';

/**
 * Online play runs the same sim on every peer, and Math.sin / cos / atan2 / hypot give
 * slightly different answers in different browsers. The sim must use sim/dmath.ts instead.
 */
const sources = import.meta.glob('../src/sim/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('sim determinism rules', () => {
  it('no engine-dependent Math functions in src/sim', () => {
    const bad: string[] = [];
    for (const [file, text] of Object.entries(sources)) {
      if (file.endsWith('/dmath.ts')) continue;
      text.split('\n').forEach((line, i) => {
        if (/Math\.(sin|cos|tan|atan|atan2|hypot|exp|log|pow|cbrt)\(/.test(line)) bad.push(`${file}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(Object.keys(sources).length).toBeGreaterThan(5);
    expect(bad).toEqual([]);
  });
});
