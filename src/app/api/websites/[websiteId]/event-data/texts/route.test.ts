import { beforeEach, expect, test, vi } from 'vitest';
import { checkAuth } from '@/lib/auth';
import { canUpdateWebsite } from '@/permissions';
import { replaceEventTexts } from '@/queries/prisma/eventTexts';
import { POST } from './route';

vi.mock('@/lib/auth', () => ({ checkAuth: vi.fn() }));
vi.mock('@/lib/clickhouse', () => ({ default: { enabled: false } }));
vi.mock('@/permissions', () => ({ canUpdateWebsite: vi.fn() }));
vi.mock('@/queries/prisma/eventTexts', () => ({ replaceEventTexts: vi.fn() }));

const texts = [{ from: 'Add Zebravink to plan', to: 'Add … to plan' }];
const base = { eventNames: ['button-click'], propertyName: 'label', texts };

const send = (body: unknown) =>
  POST(
    new Request('http://localhost/api/websites/w/event-data/texts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ websiteId: 'w' }) },
  );

beforeEach(() => {
  vi.mocked(checkAuth).mockResolvedValue({ user: { id: 'u' } } as any);
  vi.mocked(canUpdateWebsite).mockResolvedValue(true);
  vi.mocked(replaceEventTexts)
    .mockReset()
    .mockResolvedValue({ changed: 0, total: 1, counts: [1] });
});

test('only counts unless it is told otherwise', async () => {
  const response = await send(base);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ dryRun: true, changed: 0, total: 1, counts: [1] });
  expect(vi.mocked(replaceEventTexts).mock.calls[0]).toEqual(['w', { ...base, dryRun: true }]);
});

test('needs the expected number before it changes anything', async () => {
  expect((await send({ ...base, dryRun: false })).status).toBe(400);
  expect(replaceEventTexts).not.toHaveBeenCalled();
  expect((await send({ ...base, dryRun: false, expected: 1 })).status).toBe(200);
});

test('refuses visitors, viewers and people without a login', async () => {
  vi.mocked(canUpdateWebsite).mockResolvedValue(false);
  expect((await send(base)).status).toBe(401);
  vi.mocked(checkAuth).mockResolvedValue(null as any);
  expect((await send(base)).status).toBe(401);
  expect(replaceEventTexts).not.toHaveBeenCalled();
});

test('refuses a list that would change a text twice', async () => {
  const chain = [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
  ];
  expect((await send({ ...base, texts: chain })).status).toBe(400);
  expect((await send({ ...base, texts: [...texts, ...texts] })).status).toBe(400);
  expect((await send({ ...base, texts: [] })).status).toBe(400);
  expect(replaceEventTexts).not.toHaveBeenCalled();
});
