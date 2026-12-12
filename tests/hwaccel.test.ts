import { describe, expect, it } from 'vitest';
import { browserOf, isSoftwareRenderer, stepsFor } from '../src/render/hwaccel';

describe('hardware acceleration check', () => {
  it('flags software renderers', () => {
    for (const n of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
      'Google SwiftShader', 'llvmpipe (LLVM 15.0.7, 256 bits)', 'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'GDI Generic', 'Apple Software Renderer'.replace('Renderer', 'Rasterizer')]) expect(isSoftwareRenderer(n)).toBe(true);
  });
  it('passes real GPUs', () => {
    for (const n of ['ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Apple M2', 'Mali-G78',
      'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon R9 200 Series, or similar', 'Adreno (TM) 740'])
      expect(isSoftwareRenderer(n)).toBe(false);
  });
  it('picks browser steps', () => {
    expect(browserOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0')).toBe('edge');
    expect(browserOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe('chrome');
    expect(browserOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('firefox');
    expect(browserOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Snipefight/0.1.0 Chrome/156.0.0.0 Electron/45.7.0 Safari/537.36')).toBe('desktop');
    expect(stepsFor('desktop').address).toBeUndefined();
    expect(stepsFor('chrome').address).toBe('chrome://settings/system');
  });
});
