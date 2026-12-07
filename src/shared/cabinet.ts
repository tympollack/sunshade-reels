export interface CosmeticUnlock {
  unlockId: string;
  cartridgeId: string;
  scope: 'cartridge' | 'hub-profile' | 'cross-game';
  kind: 'title' | 'deck-wear' | 'cabinet' | 'hull-cosmetic' | 'swarm-cosmetic' | 'badge';
  displayName: string;
  metadata?: Record<string, unknown>;
}

export interface CabinetRewardGrant {
  playerId: string;
  cartridgeId: string;
  matchId: string;
  titles: string[];
  cosmetics: CosmeticUnlock[];
  grantedAt: string;
}

export interface CabinetBridge {
  grantRewards(grant: CabinetRewardGrant): Promise<void>;
  listGrants(playerId: string): Promise<CabinetRewardGrant[]>;
}

export interface CabinetKeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface HubProfileTitleSyncPayload {
  playerId: string;
  cartridgeId: string;
  matchId: string;
  source: 'sunshade-reels-cartridge';
  titles: Array<{
    achievementCode: string;
    title: string;
    unlockedAt: string;
  }>;
  prestigeBadges: Array<{
    unlockId: string;
    displayName: string;
    metadata?: Record<string, unknown>;
  }>;
}

export interface DartUpCosmeticSyncPayload {
  game: 'dart-up';
  playerId: string;
  cartridgeId: string;
  matchId: string;
  grantType: 'ownership';
  unlocks: Array<{
    unlockId: string;
    cosmeticKind: 'hull-cosmetic' | 'swarm-cosmetic';
    assetId: string;
    assetCategory: 'hulls' | 'trails';
    displayName: string;
    ownershipKey: string;
    metadata?: Record<string, unknown>;
  }>;
  equipSuggestions: {
    hull_skin_id?: string;
    swarm_trail_id?: string;
  };
}

export interface CabinetSyncEnvelope {
  envelopeId: string;
  syncVersion: 1;
  grant: CabinetRewardGrant;
  hubProfileTitles: HubProfileTitleSyncPayload;
  dartUpCosmetics: DartUpCosmeticSyncPayload;
  attemptCount: number;
  lastError?: string;
  updatedAt: string;
}

export interface CabinetSyncClient {
  publishGrant(envelope: CabinetSyncEnvelope): Promise<void>;
}

interface DurableCabinetState {
  version: 1;
  grants: CabinetRewardGrant[];
  outbox: CabinetSyncEnvelope[];
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function constantCase(value: string): string {
  return value
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase();
}

function dartUpAssetId(item: CosmeticUnlock): string {
  const explicit = item.metadata?.assetId;
  if (typeof explicit === 'string' && explicit.trim()) return explicit;
  const base = item.unlockId.replace(/^dartup-/, '').replace(/-/g, '_');
  if (item.kind === 'hull-cosmetic') {
    return base.startsWith('hull_')
      ? base.replace(/^hull_/, 'smuggler_hull_')
      : `smuggler_hull_${base}`;
  }
  const trailBase = base.replace(/^swarm_/, '');
  return trailBase.endsWith('_trail') ? trailBase : `${trailBase}_trail`;
}

export function buildHubProfileTitlePayload(grant: CabinetRewardGrant): HubProfileTitleSyncPayload {
  return {
    playerId: grant.playerId,
    cartridgeId: grant.cartridgeId,
    matchId: grant.matchId,
    source: 'sunshade-reels-cartridge',
    titles: grant.titles.map((title) => ({
      achievementCode: `REELS_${constantCase(grant.cartridgeId)}_${constantCase(title)}`,
      title,
      unlockedAt: grant.grantedAt,
    })),
    prestigeBadges: grant.cosmetics
      .filter((item) => item.kind === 'badge')
      .map((item) => ({
        unlockId: item.unlockId,
        displayName: item.displayName,
        metadata: item.metadata ? clone(item.metadata) : undefined,
      })),
  };
}

export function buildDartUpCosmeticDropPayload(grant: CabinetRewardGrant): DartUpCosmeticSyncPayload {
  const unlocks = grant.cosmetics
    .filter((item): item is CosmeticUnlock & { kind: 'hull-cosmetic' | 'swarm-cosmetic' } =>
      item.scope === 'cross-game' && (item.kind === 'hull-cosmetic' || item.kind === 'swarm-cosmetic')
    )
    .map((item) => {
      const assetId = dartUpAssetId(item);
      return {
        unlockId: item.unlockId,
        cosmeticKind: item.kind,
        assetId,
        assetCategory: item.kind === 'hull-cosmetic' ? 'hulls' as const : 'trails' as const,
        displayName: item.displayName,
        ownershipKey: `${grant.playerId}:${item.unlockId}`,
        metadata: item.metadata ? clone(item.metadata) : undefined,
      };
    });

  return {
    game: 'dart-up',
    playerId: grant.playerId,
    cartridgeId: grant.cartridgeId,
    matchId: grant.matchId,
    grantType: 'ownership',
    unlocks,
    equipSuggestions: {
      hull_skin_id: unlocks.find((item) => item.cosmeticKind === 'hull-cosmetic')?.assetId,
      swarm_trail_id: unlocks.find((item) => item.cosmeticKind === 'swarm-cosmetic')?.assetId,
    },
  };
}

export function buildCabinetSyncEnvelope(grant: CabinetRewardGrant, updatedAt = grant.grantedAt): CabinetSyncEnvelope {
  return {
    envelopeId: `cabinet-grant:${grant.cartridgeId}:${grant.matchId}:${grant.playerId}`,
    syncVersion: 1,
    grant: clone(grant),
    hubProfileTitles: buildHubProfileTitlePayload(grant),
    dartUpCosmetics: buildDartUpCosmeticDropPayload(grant),
    attemptCount: 0,
    updatedAt,
  };
}

export class MemoryCabinetStorage implements CabinetKeyValueStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

export class HttpCabinetSyncClient implements CabinetSyncClient {
  constructor(
    private readonly options: {
      endpoint: string;
      accessToken?: string | (() => string | undefined);
      fetchImpl?: typeof fetch;
    }
  ) {
    const url = new URL(options.endpoint);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new Error('Cabinet sync endpoint must use HTTP or HTTPS.');
    }
  }

  async publishGrant(envelope: CabinetSyncEnvelope): Promise<void> {
    const token = typeof this.options.accessToken === 'function'
      ? this.options.accessToken()
      : this.options.accessToken;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Idempotency-Key': envelope.envelopeId,
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await (this.options.fetchImpl ?? fetch)(this.options.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(envelope),
    });
    if (!response.ok) {
      throw new Error(`Hub cabinet sync failed with HTTP ${response.status}.`);
    }
  }
}

export interface CabinetSyncSummary {
  synced: number;
  pending: number;
  failed: number;
}

export class DurableCabinetBridge implements CabinetBridge {
  private state: DurableCabinetState | null = null;

  constructor(
    private readonly options: {
      storage: CabinetKeyValueStorage;
      namespace?: string;
      syncClient?: CabinetSyncClient;
      now?: () => Date;
    }
  ) {}

  async grantRewards(grant: CabinetRewardGrant): Promise<void> {
    const state = this.loadState();
    const exists = state.grants.some((existing) =>
      existing.playerId === grant.playerId &&
      existing.cartridgeId === grant.cartridgeId &&
      existing.matchId === grant.matchId
    );
    if (!exists) {
      state.grants.push(clone(grant));
      state.outbox.push(buildCabinetSyncEnvelope(grant, this.now().toISOString()));
      this.persistState(state);
    }
    await this.publishPendingGrants();
  }

  async listGrants(playerId: string): Promise<CabinetRewardGrant[]> {
    return this.loadState().grants
      .filter((grant) => grant.playerId === playerId)
      .map((grant) => clone(grant));
  }

  async publishPendingGrants(): Promise<CabinetSyncSummary> {
    const state = this.loadState();
    if (!this.options.syncClient) {
      return { synced: 0, pending: state.outbox.length, failed: 0 };
    }

    let synced = 0;
    let failed = 0;
    const remaining: CabinetSyncEnvelope[] = [];
    for (const envelope of state.outbox) {
      try {
        await this.options.syncClient.publishGrant(clone(envelope));
        synced += 1;
      } catch (error) {
        failed += 1;
        remaining.push({
          ...envelope,
          attemptCount: envelope.attemptCount + 1,
          lastError: error instanceof Error ? error.message : String(error),
          updatedAt: this.now().toISOString(),
        });
      }
    }
    state.outbox = remaining;
    this.persistState(state);
    return { synced, pending: remaining.length, failed };
  }

  async pendingSyncCount(): Promise<number> {
    return this.loadState().outbox.length;
  }

  private storageKey(): string {
    return `${this.options.namespace ?? 'sunshade-reels'}:cabinet-bridge:v1`;
  }

  private now(): Date {
    return this.options.now?.() ?? new Date();
  }

  private loadState(): DurableCabinetState {
    if (this.state) return this.state;
    const raw = this.options.storage.getItem(this.storageKey());
    if (!raw) {
      this.state = { version: 1, grants: [], outbox: [] };
      return this.state;
    }
    try {
      const parsed = JSON.parse(raw) as Partial<DurableCabinetState>;
      this.state = {
        version: 1,
        grants: Array.isArray(parsed.grants) ? parsed.grants : [],
        outbox: Array.isArray(parsed.outbox) ? parsed.outbox : [],
      };
    } catch {
      this.state = { version: 1, grants: [], outbox: [] };
    }
    return this.state;
  }

  private persistState(state: DurableCabinetState): void {
    this.options.storage.setItem(this.storageKey(), JSON.stringify(state));
  }
}

export function createBrowserCabinetBridge(options: {
  syncClient?: CabinetSyncClient;
  namespace?: string;
} = {}): CabinetBridge {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const probeKey = 'sunshade-reels:storage-probe';
      window.localStorage.setItem(probeKey, '1');
      window.localStorage.removeItem(probeKey);
      return new DurableCabinetBridge({
        storage: window.localStorage,
        namespace: options.namespace,
        syncClient: options.syncClient,
      });
    } catch {
      return new InMemoryCabinetBridge();
    }
  }
  return new InMemoryCabinetBridge();
}

export class InMemoryCabinetBridge implements CabinetBridge {
  private readonly grantsByPlayer = new Map<string, CabinetRewardGrant[]>();

  async grantRewards(grant: CabinetRewardGrant): Promise<void> {
    const existing = this.grantsByPlayer.get(grant.playerId) ?? [];
    if (existing.some((g) => g.matchId === grant.matchId && g.cartridgeId === grant.cartridgeId)) {
      return;
    }
    existing.push(clone(grant));
    this.grantsByPlayer.set(grant.playerId, existing);
  }

  async listGrants(playerId: string): Promise<CabinetRewardGrant[]> {
    return (this.grantsByPlayer.get(playerId) ?? []).map((grant) => clone(grant));
  }
}
