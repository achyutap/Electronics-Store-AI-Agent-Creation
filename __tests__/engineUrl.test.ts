import { normalizeEngineUrl } from '../src/lib/agent';

test('a bare IP gets http:// and the engine port', () => {
  expect(normalizeEngineUrl(' 192.168.1.5 ')).toBe('http://192.168.1.5:8000');
});

test('an explicit port, scheme and path are kept; trailing slashes go', () => {
  expect(normalizeEngineUrl('http://10.0.0.2:9000/')).toBe('http://10.0.0.2:9000');
  expect(normalizeEngineUrl('HTTPS://engine.example.com/api')).toBe('https://engine.example.com/api');
});

test('garbage is rejected', () => {
  expect(normalizeEngineUrl('')).toBeNull();
  expect(normalizeEngineUrl('http://')).toBeNull();
  expect(normalizeEngineUrl('my pc')).toBeNull();
});
