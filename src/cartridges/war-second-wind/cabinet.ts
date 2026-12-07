import type { CastLedgerEntry, RollTrajectoryStep } from '@digitalcanopy/reels-engine';
import { evaluateCastLedgerBadges } from '@digitalcanopy/reels-engine';
import type { CabinetRewardGrant, CosmeticUnlock } from '../../shared/cabinet';
import type { WarState } from './types';

export function computeDeckWearLayer(state: WarState): number {
  const wearScore = state.removedCardIds.length / 8 + state.warsTriggered / 3 + (state.secondWindUsed ? 1 : 0);
  return Math.max(0, Math.min(5, Math.floor(wearScore)));
}

function cosmetic(unlockId: string, kind: CosmeticUnlock['kind'], displayName: string, metadata?: Record<string, unknown>): CosmeticUnlock {
  return {
    unlockId,
    cartridgeId: 'war-second-wind',
    scope: kind === 'title' ? 'hub-profile' : kind === 'hull-cosmetic' || kind === 'swarm-cosmetic' ? 'cross-game' : 'cartridge',
    kind,
    displayName,
    metadata,
  };
}

export function evaluateWarCabinetRewards(input: {
  playerId: string;
  matchId: string;
  rootSeed: string;
  state: WarState;
  steps: RollTrajectoryStep[];
  awardedAt?: string;
}): CabinetRewardGrant {
  const didWin = input.state.gameWinner != null;
  const ledgerEntries: CastLedgerEntry[] = evaluateCastLedgerBadges({
    matchId: input.matchId,
    cartridgeId: 'war-second-wind',
    rootSeed: input.rootSeed,
    playerId: input.playerId,
    didWin,
    steps: input.steps,
    awardedAt: input.awardedAt,
  });
  const titles = new Set<string>();
  const cosmetics: CosmeticUnlock[] = [];
  const deckWearLayer = computeDeckWearLayer(input.state);

  cosmetics.push(
    cosmetic(`wsw-deck-wear-${deckWearLayer}`, 'deck-wear', `Deck Wear Layer ${deckWearLayer}`, {
      removedCards: input.state.removedCardIds.length,
      warsTriggered: input.state.warsTriggered,
    })
  );

  if (input.state.secondWindUsed) {
    titles.add('Second Wind');
    cosmetics.push(cosmetic('wsw-cabinet-second-wind', 'cabinet', "Musketeer's Table: Second Wind Cabinet"));
  }
  if (input.state.maxWarChainDepth >= 3) {
    titles.add('Warlord of the Chain');
    cosmetics.push(cosmetic('wsw-cabinet-chain-war', 'cabinet', 'Chain-War trophy rail'));
  }
  if (input.state.p1MaxTrumpStreak >= 3 || input.state.p2MaxTrumpStreak >= 3) {
    cosmetics.push(cosmetic('wsw-cabinet-trump-laurel', 'cabinet', 'Trump Laurel card frame'));
  }
  for (const entry of ledgerEntries) {
    if (entry.badge === 'SECOND_WIND') titles.add('Second Wind');
    if (entry.badge === 'AGAINST_ALL_ODDS') titles.add('Against All Odds');
    if (entry.badge === 'GAME_MASTER') titles.add('Musketeer of the Last Hold');
    cosmetics.push(cosmetic(`wsw-badge-${entry.badge.toLowerCase()}`, 'badge', entry.summary, { rollIndex: entry.rollIndex }));
  }

  return {
    playerId: input.playerId,
    cartridgeId: 'war-second-wind',
    matchId: input.matchId,
    titles: Array.from(titles),
    cosmetics,
    grantedAt: input.awardedAt ?? new Date().toISOString(),
  };
}
