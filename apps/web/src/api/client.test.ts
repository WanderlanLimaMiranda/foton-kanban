import { describe, expect, it } from 'vitest';
import { apiUrl } from './client';

describe('apiUrl', () => {
  it('aceita caminhos normais com consulta', () => {
    expect(apiUrl('/projects/abc/items?q=a/../b')).toBe('/api/v1/projects/abc/items?q=a/../b');
  });

  it.each([
    '/organizations/x/../../me',
    '/projects/..',
    '/boards/a%2F..',
    '/b/x\\..',
    '/o/x#y',
    '/o/x/.\t./me',
    '/o/x%3F/members',
    '/o/ã/x',
  ])('recusa %s', (path) => {
    expect(() => apiUrl(path)).toThrow('Endereço inválido.');
  });
});
