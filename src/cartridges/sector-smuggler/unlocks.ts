import type { RollTrajectoryStep } from '@digitalcanopy/reels-engine';
import { evaluateCastLedgerBadges } from '@digitalcanopy/reels-engine';
import type { CabinetRewardGrant, CosmeticUnlock } from '../../shared/cabinet';
import type { SmugglerState } from './types';

function cosmetic(unlockId: string, kind: CosmeticUnlock['kind'], displayName: string, metadata?: Record<string, unknown>): CosmeticUnlock {
  return {
    unlockId,
    cartridgeId: 'dart-up-sector-smuggler',
    scope: kind === 'hull-cosmetic' || kind === 'swarm-cosmetic' ? 'cross-game' : kind === 'title' ? 'hub-profile' : 'cartridge',
    kind,
    displayName,
    metadata,
  };
}

export function evaluateSmugglerCabinetRewards(input: {
  playerId: string;
  matchId: string;
  rootSeed: string;
  state: SmugglerState;
  steps: RollTrajectoryStep[];
  awardedAt?: string;
}): CabinetRewardGrant {
  const didWin = input.state.status === 'extracted';
  const entries = evaluateCastLedgerBadges({
    matchId: input.matchId,
    cartridgeId: 'dart-up-sector-smuggler',
    rootSeed: input.rootSeed,
    playerId: input.playerId,
    didWin,
    steps: input.steps,
    awardedAt: input.awardedAt,
  });
  const titles = new Set<string>();
  const cosmetics: CosmeticUnlock[] = [];

  if (didWin) {
    cosmetics.push(cosmetic('smug-cabinet-sector-runner', 'cabinet', 'Sector Runner cabinet plaque'));
    cosmetics.push(cosmetic('dartup-hull-smuggler-ghoststripe', 'hull-cosmetic', 'Ghost Stripe hull livery', { game: 'dart-up', assetId: 'smuggler_hull_ghoststripe', assetCategory: 'hulls' }));
  }
  if (input.state.contrabandHoldCount >= 3 && didWin) {
    titles.add('Smuggler King');
    cosmetics.push(cosmetic('dartup-swarm-crimson-manifest', 'swarm-cosmetic', 'Crimson Manifest drone swarm', { game: 'dart-up', assetId: 'crimson_manifest_trail', assetCategory: 'trails' }));
  }
  if (input.state.renegadePivotUsed) {
    titles.add('Renegade Pivot');
    cosmetics.push(cosmetic('smug-cabinet-renegade-compass', 'cabinet', 'Renegade Compass trophy'));
  }
  if (input.state.hullIntegrity > 0 && input.state.hullIntegrity <= 5) {
    titles.add('Ghost Ship');
    cosmetics.push(cosmetic('dartup-hull-ghostship-plating', 'hull-cosmetic', 'Ghost Ship plating', { game: 'dart-up', assetId: 'smuggler_hull_ghostship_plating', assetCategory: 'hulls', hullIntegrity: input.state.hullIntegrity }));
  }
  for (const entry of entries) {
    if (entry.badge === 'SMUGGLER_KING') titles.add('Smuggler King');
    if (entry.badge === 'GHOST_SHIP') titles.add('Ghost Ship');
    if (entry.badge === 'AGAINST_ALL_ODDS') titles.add('Against All Odds');
    cosmetics.push(cosmetic(`smug-badge-${entry.badge.toLowerCase()}`, 'badge', entry.summary, { rollIndex: entry.rollIndex }));
  }

  return {
    playerId: input.playerId,
    cartridgeId: 'dart-up-sector-smuggler',
    matchId: input.matchId,
    titles: Array.from(titles),
    cosmetics,
    grantedAt: input.awardedAt ?? new Date().toISOString(),
  };
}
