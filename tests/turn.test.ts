import { describe, expect, it } from 'vitest';
import { parseTurnResponse, turnEndpoint } from '../src/net/turn';

describe('TURN credentials', () => {
  it('keeps turn/turns URLs, drops STUN and port 53', () => {
    const out = parseTurnResponse({
      iceServers: [
        { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:53'] },
        {
          urls: [
            'turn:turn.cloudflare.com:3478?transport=udp',
            'turn:turn.cloudflare.com:53?transport=udp',
            'turns:turn.cloudflare.com:443?transport=tcp',
          ],
          username: 'u',
          credential: 'c',
        },
      ],
    });
    expect(out).toEqual([{ urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: 'u', credential: 'c' }]);
  });

  it('accepts the older single-object shape and rejects junk', () => {
    expect(parseTurnResponse({ iceServers: { urls: 'turn:x:3478', username: 'u', credential: 'c' } })).toHaveLength(1);
    expect(parseTurnResponse({ iceServers: [{ urls: 'turn:x:3478' }] })).toEqual([]);
    expect(parseTurnResponse(null)).toEqual([]);
    expect(parseTurnResponse({ error: 'not configured' })).toEqual([]);
  });

  it('asks the Worker only on the real site, unless overridden', () => {
    const at = (hostname: string, search = '') => turnEndpoint({ hostname, search, origin: `https://${hostname}` });
    expect(at('snipefight.com')).toBe('https://snipefight.com/api/turn');
    expect(at('www.snipefight.com')).toBe('https://www.snipefight.com/api/turn');
    expect(at('localhost')).toBeNull();
    expect(at('localhost', '?turn=http://127.0.0.1:8787')).toBe('http://127.0.0.1:8787');
    expect(at('snipefight.com', '?turn=off')).toBeNull();
  });
});
