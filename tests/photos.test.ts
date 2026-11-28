import { describe, expect, it } from 'vitest';
import { loopbackMesh } from '../src/net/mesh';
import { PhotoShare } from '../src/net/photos';
import { isPhoto } from '../src/profile';

const A = 'data:image/webp;base64,UklGRg==';
const B = 'data:image/jpeg;base64,/9j/4AAQ';

describe('profile photos', () => {
  it('only accepts small base64 images', () => {
    expect(isPhoto(A)).toBe(true);
    expect(isPhoto('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false); // svg can carry script
    expect(isPhoto('javascript:alert(1)')).toBe(false);
    expect(isPhoto('data:image/png;base64,AAAA" onerror="x')).toBe(false);
    expect(isPhoto(`data:image/png;base64,${'A'.repeat(70_000)}`)).toBe(false);
    expect(isPhoto(42)).toBe(false);
  });

  it('every peer gets every other peer\'s photo, and changes and removals follow', () => {
    const net = loopbackMesh(3, { latencyMs: 30 });
    const shares = net.meshes.map((m, i) => new PhotoShare(m, i === 0 ? A : i === 1 ? B : null));
    net.advance(100);
    expect(shares[1].get('p0')).toBe(A);
    expect(shares[2].get('p0')).toBe(A);
    expect(shares[0].get('p1')).toBe(B);
    expect(shares[0].get('p2')).toBeNull();
    expect(shares[0].get('p0')).toBe(A); // our own
    shares[0].set(null);
    shares[1].set(A);
    net.advance(100);
    expect(shares[2].get('p0')).toBeNull();
    expect(shares[2].get('p1')).toBe(A);
  });

  it('ignores a photo that is not a safe image', () => {
    const net = loopbackMesh(2, { latencyMs: 10 });
    const share = new PhotoShare(net.meshes[0], null);
    net.meshes[1].sendReliable('p0', { t: 'photo', photo: 'data:text/html;base64,PGI+' });
    net.advance(50);
    expect(share.get('p1')).toBeNull();
  });
});
