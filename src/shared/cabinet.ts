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

export class InMemoryCabinetBridge implements CabinetBridge {
  private readonly grantsByPlayer = new Map<string, CabinetRewardGrant[]>();

  async grantRewards(grant: CabinetRewardGrant): Promise<void> {
    const existing = this.grantsByPlayer.get(grant.playerId) ?? [];
    if (existing.some((g) => g.matchId === grant.matchId && g.cartridgeId === grant.cartridgeId)) {
      return;
    }
    existing.push(JSON.parse(JSON.stringify(grant)) as CabinetRewardGrant);
    this.grantsByPlayer.set(grant.playerId, existing);
  }

  async listGrants(playerId: string): Promise<CabinetRewardGrant[]> {
    return (this.grantsByPlayer.get(playerId) ?? []).map((grant) =>
      JSON.parse(JSON.stringify(grant)) as CabinetRewardGrant
    );
  }
}
