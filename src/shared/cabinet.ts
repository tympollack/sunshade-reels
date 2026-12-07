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
  key(index: number): string | null;
  readonly length: number;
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

  get length(): number {
    return this.values.size;
  }

  key(index: number): string | null {
    return Array.from(this.values.keys())[index] ?? null;
  }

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

interface DurableCabinetEntry {
  version: 1;
  grant: CabinetRewardGrant;
  envelope: CabinetSyncEnvelope | null;
}

function grantFingerprint(grant: CabinetRewardGrant): string {
  const { grantedAt: _grantedAt, ...identity } = grant;
  return JSON.stringify(identity);
}

/**
 * Durable cabinet bridge backed by per-entry storage keys.
 *
 * Each match's reward document lives under its own key, so concurrent browser
 * tabs never overwrite one another's entries and a failed write leaves no
 * phantom in-memory state behind: every operation reads storage fresh, and the
 * entry document (grant + outbox envelope) is written in a single atomic
 * setItem before any publish attempt.
 */
export class DurableCabinetBridge implements CabinetBridge {
  constructor(
    private readonly options: {
      storage: CabinetKeyValueStorage;
      namespace?: string;
      syncClient?: CabinetSyncClient;
      now?: () => Date;
    }
  ) {}

  async grantRewards(grant: CabinetRewardGrant): Promise<void> {
    const key = this.entryKey(grant.cartridgeId, grant.matchId, grant.playerId);
    const existing = this.readEntry(key);
    if (!existing) {
      const entry: DurableCabinetEntry = {
        version: 1,
        grant: clone(grant),
        envelope: buildCabinetSyncEnvelope(grant, this.now().toISOString()),
      };
      this.options.storage.setItem(key, JSON.stringify(entry));
    } else if (grantFingerprint(existing.grant) !== grantFingerprint(grant)) {
      throw new Error(
        `Match "${grant.matchId}" already has recorded cabinet rewards that differ from this run. ` +
          'A match ID identifies one immutable run; use a fresh match ID for a new run.'
      );
    }
    await this.publishPendingGrants();
  }

  async listGrants(playerId: string): Promise<CabinetRewardGrant[]> {
    return this.readEntries()
      .map(([, entry]) => entry.grant)
      .filter((grant) => grant.playerId === playerId)
      .map((grant) => clone(grant));
  }

  async publishPendingGrants(): Promise<CabinetSyncSummary> {
    const entries = this.readEntries().filter(([, entry]) => entry.envelope !== null);
    if (!this.options.syncClient) {
      return { synced: 0, pending: entries.length, failed: 0 };
    }

    let synced = 0;
    let failed = 0;
    let pending = 0;
    for (const [key, entry] of entries) {
      const envelope = entry.envelope!;
      try {
        await this.options.syncClient.publishGrant(clone(envelope));
        synced += 1;
        this.writeEntry(key, { ...entry, envelope: null });
      } catch (error) {
        failed += 1;
        pending += 1;
        this.writeEntry(key, {
          ...entry,
          envelope: {
            ...envelope,
            attemptCount: envelope.attemptCount + 1,
            lastError: error instanceof Error ? error.message : String(error),
            updatedAt: this.now().toISOString(),
          },
        });
      }
    }
    return { synced, pending, failed };
  }

  async pendingSyncCount(): Promise<number> {
    return this.readEntries().filter(([, entry]) => entry.envelope !== null).length;
  }

  private entryPrefix(): string {
    return `${this.options.namespace ?? 'sunshade-reels'}:cabinet-bridge:v1:entry:`;
  }

  private entryKey(cartridgeId: string, matchId: string, playerId: string): string {
    return `${this.entryPrefix()}${cartridgeId}:${matchId}:${playerId}`;
  }

  private now(): Date {
    return this.options.now?.() ?? new Date();
  }

  private entryKeys(): string[] {
    const prefix = this.entryPrefix();
    const keys: string[] = [];
    for (let index = 0; index < this.options.storage.length; index += 1) {
      const key = this.options.storage.key(index);
      if (key && key.startsWith(prefix)) keys.push(key);
    }
    return keys;
  }

  private readEntry(key: string): DurableCabinetEntry | null {
    const raw = this.options.storage.getItem(key);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<DurableCabinetEntry>;
      if (!parsed.grant || typeof parsed.grant !== 'object') return null;
      return {
        version: 1,
        grant: parsed.grant as CabinetRewardGrant,
        envelope: parsed.envelope && typeof parsed.envelope === 'object'
          ? (parsed.envelope as CabinetSyncEnvelope)
          : null,
      };
    } catch {
      return null;
    }
  }

  private readEntries(): Array<[string, DurableCabinetEntry]> {
    const entries: Array<[string, DurableCabinetEntry]> = [];
    for (const key of this.entryKeys()) {
      const entry = this.readEntry(key);
      if (entry) entries.push([key, entry]);
    }
    return entries;
  }

  private writeEntry(key: string, entry: DurableCabinetEntry): void {
    this.options.storage.setItem(key, JSON.stringify(entry));
  }
}

export function createBrowserCabinetBridge(options: {
  syncClient?: CabinetSyncClient;
  namespace?: string;
} = {}): CabinetBridge {
  if (typeof window !== 'undefined') {
    try {
      // Accessing window.localStorage itself can throw a SecurityError when the
      // browser denies storage, so the probe must live inside the try block.
      const storage = window.localStorage;
      if (!storage) return new InMemoryCabinetBridge();
      const probeKey = 'sunshade-reels:storage-probe';
      storage.setItem(probeKey, '1');
      storage.removeItem(probeKey);
      return new DurableCabinetBridge({
        storage,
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
