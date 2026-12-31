import { describe, expect, it } from 'vitest';
import m from '../public/manifest.json';

// Owlbear Rodeo refuses a manifest whose description is longer than 128 characters.

describe('the extension manifest', () => {
  it('fits Owlbear Rodeo\'s limits', () => {
    expect(m.manifest_version).toBe(1);
    expect(typeof m.name).toBe('string');
    expect(m.description.length).toBeLessThanOrEqual(128);
    expect(m.action?.popover).toMatch(/^\//);
  });
});
