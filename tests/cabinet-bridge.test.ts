import { describe, expect, it } from 'vitest';
import {
  DurableCabinetBridge,
  HttpCabinetSyncClient,
  InMemoryCabinetBridge,
  MemoryCabinetStorage,
  buildCabinetSyncEnvelope,
  buildDartUpCosmeticDropPayload,
  buildHubProfileTitlePayload,
  createBrowserCabinetBridge,
  type CabinetRewardGrant,
  type CabinetSyncEnvelope,
} from '../src/shared/cabinet';
import { simulateWarSecondWindCartridge } from '../src/host/simulation';

const grant: CabinetRewardGrant = {
  playerId: 'player-1',
  cartridgeId: 'dart-up-sector-smuggler',
  matchId: 'match-1',
  titles: ['Smuggler King', 'Renegade Pivot'],
  cosmetics: [
    {
      unlockId: 'dartup-hull-smuggler-ghoststripe',
      cartridgeId: 'dart-up-sector-smuggler',
      scope: 'cross-game',
      kind: 'hull-cosmetic',
      displayName: 'Ghost Stripe hull livery',
      metadata: { game: 'dart-up', assetId: 'smuggler_hull_ghoststripe', assetCategory: 'hulls' },
    },
    {
      unlockId: 'dartup-swarm-crimson-manifest',
      cartridgeId: 'dart-up-sector-smuggler',
      scope: 'cross-game',
      kind: 'swarm-cosmetic',
      displayName: 'Crimson Manifest drone swarm',
      metadata: { game: 'dart-up', assetId: 'crimson_manifest_trail', assetCategory: 'trails' },
    },
    {
      unlockId: 'smug-badge-smuggler_king',
      cartridgeId: 'dart-up-sector-smuggler',
      scope: 'cartridge',
      kind: 'badge',
      displayName: 'Smuggler King badge',
      metadata: { rollIndex: 7 },
    },
  ],
  grantedAt: '2026-01-01T00:00:00.000Z',
};

describe('cabinet synchronization contracts', () => {
  it('builds deterministic Hub title and Dart Up ownership payloads', () => {
    const hubPayload = buildHubProfileTitlePayload(grant);
    expect(hubPayload.titles.map((row) => row.achievementCode)).toEqual([
      'REELS_DART_UP_SECTOR_SMUGGLER_SMUGGLER_KING',
      'REELS_DART_UP_SECTOR_SMUGGLER_RENEGADE_PIVOT',
    ]);
    expect(hubPayload.prestigeBadges).toHaveLength(1);

    const dartPayload = buildDartUpCosmeticDropPayload(grant);
    expect(dartPayload.game).toBe('dart-up');
    expect(dartPayload.grantType).toBe('ownership');
    expect(dartPayload.unlocks.map((row) => row.assetId)).toEqual([
      'smuggler_hull_ghoststripe',
      'crimson_manifest_trail',
    ]);
    expect(dartPayload.equipSuggestions).toEqual({
      hull_skin_id: 'smuggler_hull_ghoststripe',
      swarm_trail_id: 'crimson_manifest_trail',
    });

    const envelope = buildCabinetSyncEnvelope(grant);
    expect(envelope.envelopeId).toBe('cabinet-grant:dart-up-sector-smuggler:match-1:player-1');
    expect(envelope.hubProfileTitles.titles).toHaveLength(2);
  });

  it('persists grants across bridge instances and deduplicates by match', async () => {
    const storage = new MemoryCabinetStorage();
    const first = new DurableCabinetBridge({ storage });
    await first.grantRewards(grant);
    await first.grantRewards(grant);

    const second = new DurableCabinetBridge({ storage });
    expect(await second.listGrants('player-1')).toHaveLength(1);
    expect(await second.pendingSyncCount()).toBe(1);
  });

  it('keeps failed remote synchronization in an idempotent retry outbox', async () => {
    const storage = new MemoryCabinetStorage();
    const published: CabinetSyncEnvelope[] = [];
    let shouldFail = true;
    const bridge = new DurableCabinetBridge({
      storage,
      now: () => new Date('2026-01-01T00:00:01.000Z'),
      syncClient: {
        async publishGrant(envelope) {
          if (shouldFail) throw new Error('hub unavailable');
          published.push(envelope);
        },
      },
    });

    await bridge.grantRewards(grant);
    expect(await bridge.pendingSyncCount()).toBe(1);

    shouldFail = false;
    const summary = await bridge.publishPendingGrants();
    expect(summary).toEqual({ synced: 1, pending: 0, failed: 0 });
    expect(published).toHaveLength(1);
    expect(published[0].attemptCount).toBe(1);
    expect(published[0].lastError).toBe('hub unavailable');
  });

  it('posts sync envelopes with bearer auth and the stable idempotency key', async () => {
    const requests: Array<{ url: unknown; init?: RequestInit }> = [];
    const fetchImpl = (async (url: unknown, init?: RequestInit) => {
      requests.push({ url, init });
      return { ok: true, status: 200 } as Response;
    }) as unknown as typeof fetch;
    const client = new HttpCabinetSyncClient({
      endpoint: 'https://hub.example.invalid/api/reels/cabinet/grants',
      accessToken: () => 'token-123',
      fetchImpl,
    });

    await client.publishGrant(buildCabinetSyncEnvelope(grant));
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('https://hub.example.invalid/api/reels/cabinet/grants');
    expect((requests[0].init?.headers as Record<string, string>)['Idempotency-Key']).toBe(
      'cabinet-grant:dart-up-sector-smuggler:match-1:player-1'
    );
    expect((requests[0].init?.headers as Record<string, string>).Authorization).toBe('Bearer token-123');
    expect(JSON.parse(String(requests[0].init?.body)).dartUpCosmetics.unlocks).toHaveLength(2);
  });

  it('preserves entries written by other bridge instances sharing the same storage', async () => {
    // Regression: two browser tabs each hold a bridge over the same localStorage.
    // Alternating writes must never erase one another's grants or outbox entries.
    const storage = new MemoryCabinetStorage();
    const tabOne = new DurableCabinetBridge({ storage });
    const tabTwo = new DurableCabinetBridge({ storage });

    await tabOne.grantRewards(grant);
    await tabTwo.grantRewards({ ...grant, matchId: 'match-2', titles: ['Ghost Ship'] });
    await tabOne.grantRewards({ ...grant, matchId: 'match-3', titles: ['Second Wind'] });

    const fresh = new DurableCabinetBridge({ storage });
    const matchIds = (await fresh.listGrants('player-1')).map((row) => row.matchId).sort();
    expect(matchIds).toEqual(['match-1', 'match-2', 'match-3']);
    expect(await fresh.pendingSyncCount()).toBe(3);
  });

  it('retries persistence after a rejected storage write instead of reporting false success', async () => {
    // Regression: when setItem throws (e.g. quota), nothing may be cached, so a
    // later retry must attempt the write again rather than dedupe a phantom grant.
    const storage = new MemoryCabinetStorage();
    let writesArmed = false;
    const flaky = {
      get length() { return storage.length; },
      key: (index: number) => storage.key(index),
      getItem: (key: string) => storage.getItem(key),
      removeItem: (key: string) => storage.removeItem(key),
      setItem(key: string, value: string) {
        if (!writesArmed) throw new Error('QuotaExceededError');
        storage.setItem(key, value);
      },
    };
    const bridge = new DurableCabinetBridge({ storage: flaky });

    await expect(bridge.grantRewards(grant)).rejects.toThrow('QuotaExceededError');
    expect(await bridge.listGrants('player-1')).toHaveLength(0);

    writesArmed = true;
    await bridge.grantRewards(grant);
    expect(await bridge.listGrants('player-1')).toHaveLength(1);
    expect(await bridge.pendingSyncCount()).toBe(1);
  });

  it('rejects conflicting reruns that reuse an immutable match identity', async () => {
    const storage = new MemoryCabinetStorage();
    const bridge = new DurableCabinetBridge({ storage });
    await bridge.grantRewards(grant);

    await expect(
      bridge.grantRewards({ ...grant, titles: ['Ghost Ship'], cosmetics: [] })
    ).rejects.toThrow(/immutable run/);

    // Identical retry of the same run remains a no-op, not an error.
    await expect(bridge.grantRewards(cloneGrant(grant))).resolves.toBeUndefined();
    expect(await bridge.listGrants('player-1')).toHaveLength(1);
  });

  it('falls back to in-memory storage when the browser denies localStorage access', () => {
    // Regression: accessing window.localStorage itself can throw a SecurityError;
    // the factory must not blank the page in that situation.
    const originalWindow = (globalThis as { window?: unknown }).window;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: Object.create(null, {
        localStorage: {
          get() {
            throw new Error('SecurityError: access denied');
          },
        },
      }),
    });
    try {
      const bridge = createBrowserCabinetBridge();
      expect(bridge).toBeInstanceOf(InMemoryCabinetBridge);
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        Object.defineProperty(globalThis, 'window', { configurable: true, value: originalWindow });
      }
    }
  });
});

function cloneGrant(value: CabinetRewardGrant): CabinetRewardGrant {
  return JSON.parse(JSON.stringify(value)) as CabinetRewardGrant;
}

describe('cartridge simulation cabinet bridge integration', () => {
  it('records generated cabinet rewards through the configured bridge exactly once', async () => {
    const bridge = new InMemoryCabinetBridge();
    const config = {
      rootSeed: 'cabinet-integration-seed',
      matchId: 'cabinet-integration-match',
      playerId: 'Tymz',
      rollCount: 5,
      cabinetBridge: bridge,
    };
    const first = await simulateWarSecondWindCartridge(config);
    await simulateWarSecondWindCartridge(config);

    const grants = await bridge.listGrants('Tymz');
    expect(grants).toHaveLength(1);
    expect(grants[0].matchId).toBe(first.matchId);
    expect(grants[0].cartridgeId).toBe('war-second-wind');
  }, 20000);
});
