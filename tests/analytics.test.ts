import { describe, expect, it } from 'vitest';
import workerSrc from '../cloudflare/events-worker.js?raw';
import { analyticsEndpoint, browserFamily, deviceClass, referrerDomain, roomTag } from '../src/analytics';

const loc = (hostname: string, search = '') => ({ hostname, search, origin: `https://${hostname}` });

describe('anonymous stats (client)', () => {
  it('sends only from the real site, and can be turned off or redirected', () => {
    expect(analyticsEndpoint(loc('snipefight.com'))).toBe('https://snipefight.com/api/e');
    expect(analyticsEndpoint(loc('www.snipefight.com'))).toBe('https://www.snipefight.com/api/e');
    expect(analyticsEndpoint(loc('localhost'))).toBeNull();
    expect(analyticsEndpoint(loc('yusefmustafa.github.io'))).toBeNull();
    expect(analyticsEndpoint(loc('snipefight.com', '?analytics=off'))).toBeNull();
    expect(analyticsEndpoint(loc('localhost', '?analytics=http://localhost:8787/api/e'))).toBe('http://localhost:8787/api/e');
  });

  it('keeps only the referring domain, never the full address or our own site', () => {
    expect(referrerDomain('https://www.reddit.com/r/games/comments/abc?x=1', 'snipefight.com')).toBe('reddit.com');
    expect(referrerDomain('https://snipefight.com/2/', 'snipefight.com')).toBe('');
    expect(referrerDomain('', 'snipefight.com')).toBe('');
  });

  it('tags a room the same way on every browser without revealing the code', () => {
    expect(roomTag('abcd2345')).toBe(roomTag('abcd2345'));
    expect(roomTag('abcd2345')).not.toBe(roomTag('abcd2346'));
    expect(roomTag('abcd2345')).toMatch(/^[0-9a-f]{16}$/);
    expect(roomTag('abcd2345')).not.toContain('abcd');
  });

  it('sorts devices and browsers into a few buckets', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
    const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
    const firefox = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';
    const edge = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0';
    expect(deviceClass(iphone, true, 390)).toBe('phone');
    expect(deviceClass(ipad, true, 820)).toBe('tablet');
    expect(deviceClass(ipad, false, 900)).toBe('desktop'); // a real Mac
    expect(deviceClass(firefox, false, 1080)).toBe('desktop');
    expect(browserFamily(iphone)).toBe('safari');
    expect(browserFamily(firefox)).toBe('firefox');
    expect(browserFamily(edge)).toBe('edge');
  });
});

// The Worker is a plain file pasted into Cloudflare's dashboard, so it exports only its handler.
// Load a copy that also exports its helpers.
async function loadWorker() {
  const code = workerSrc.replace('export default {', 'const __worker = {');
  return new Function(`${code}\nreturn { default: __worker, SCHEMA, toDataPoint, statsQueries };`)() as {
    default: { fetch(r: Request, env: Record<string, unknown>): Promise<Response> };
    SCHEMA: Record<string, { s: string[]; n: string[] }>;
    toDataPoint(ctx: object, ev: object, country: string): { indexes: string[]; blobs: string[]; doubles: number[] } | null;
    statsQueries(days: number, build: string): [string, string][];
  };
}

const ctx = { aid: '0123456789abcdef', sid: 'fedcba9876543210', build: 'prod', proto: 61, device: 'phone', browser: 'safari' };

describe('events Worker', () => {
  it('stores a known event in fixed columns, within Analytics Engine limits', async () => {
    const w = await loadWorker();
    const p = w.toDataPoint(ctx, { e: 'peer_connected', i: 'touch', p: { path: 'relay', local: 'relay', remote: 'srflx', protocol: 'udp', room: 'abc', ms: 812.4, first: true, turn: true, peers: 1, name: 'Sam' } }, 'US')!;
    expect(p.indexes).toEqual(['0123456789abcdef']);
    expect(p.blobs.slice(0, 9)).toEqual(['peer_connected', 'prod', 'phone', 'touch', 'safari', 'fedcba9876543210', 'US', '0123456789abcdef', 'relay']);
    expect(p.doubles).toEqual([61, 812.4, 1, 1, 1]);
    expect(p.blobs.join('')).not.toContain('Sam'); // fields outside the schema are dropped
    for (const s of Object.values(w.SCHEMA)) {
      expect(8 + s.s.length).toBeLessThanOrEqual(20);
      expect(1 + s.n.length).toBeLessThanOrEqual(20);
    }
  });

  it('ignores unknown events and bad ids', async () => {
    const w = await loadWorker();
    expect(w.toDataPoint(ctx, { e: 'whatever', p: {} }, '')).toBeNull();
    const p = w.toDataPoint({ ...ctx, aid: '1.2.3.4' }, { e: 'play_again', p: {} }, '')!;
    expect(p.indexes).toEqual(['unknown']);
  });

  it('accepts posts from the site only, and needs its binding', async () => {
    const w = await loadWorker();
    const written: unknown[] = [];
    const env = { EVENTS: { writeDataPoint: (d: unknown) => written.push(d) } };
    const body = JSON.stringify({ c: ctx, ev: [{ e: 'page_view', i: 'kbm', p: { entry: 'home' } }, { e: 'nope' }] });
    const post = (origin: string) => new Request('https://snipefight.com/api/e', { method: 'POST', body, headers: { Origin: origin } });
    expect((await w.default.fetch(post('https://evil.example'), env)).status).toBe(403);
    expect((await w.default.fetch(post('https://snipefight.com'), {})).status).toBe(503);
    expect((await w.default.fetch(post('https://snipefight.com'), env)).status).toBe(204);
    expect(written).toHaveLength(1);
  });

  it('keeps the stats page behind the /dev/ login', async () => {
    const w = await loadWorker();
    const res = await w.default.fetch(new Request('https://snipefight.com/dev/stats'), { CF_ACCOUNT_ID: 'a', CF_API_TOKEN: 'b' });
    expect(res.status).toBe(403);
    for (const [, q] of w.statsQueries(7, 'prod')) expect(q).toContain("blob2 = 'prod'");
  });
});
