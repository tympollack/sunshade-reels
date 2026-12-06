import type { BankedStub, BlindSkillSubmission, DeterministicRoll, StubResolutionRecord, StubVault } from '@digitalcanopy/reels-engine';
import { clamp, hashFloat } from '../../shared/deterministic';
import type { HeistPayout, MinigameEvaluation } from './types';

export const HIGH_STAKES_HEIST_TAGS = new Set(['SYNDICATE_DROP', 'JACKPOT_VAULT', 'CUSTOMS_SWEEP']);

export function isBankableHeistRoll(roll: DeterministicRoll): boolean {
  return roll.isHighStakes || HIGH_STAKES_HEIST_TAGS.has(roll.eventTag);
}

export async function bankHighStakesHeist(input: {
  vault: StubVault;
  matchId: string;
  roll: DeterministicRoll;
  expiresAt?: string | null;
}): Promise<BankedStub> {
  if (!isBankableHeistRoll(input.roll)) {
    throw new Error(`Roll ${input.roll.index} (${input.roll.eventTag}) is not a bankable high-stakes heist trigger.`);
  }
  return input.vault.bankRollStub({
    matchId: input.matchId,
    cartridgeId: 'dart-up-sector-smuggler',
    roll: input.roll,
    expiresAt: input.expiresAt ?? null,
  });
}

export function createHeistSkillSubmission(
  evaluation: MinigameEvaluation,
  rollIndex: number,
  submittedAt = new Date().toISOString()
): BlindSkillSubmission {
  return {
    rollIndex,
    minigameId: evaluation.minigameId,
    rawScore: evaluation.rawScore,
    maxScore: evaluation.maxScore,
    clientSignature: `smuggler-heist:${evaluation.minigameId}:${rollIndex}:${evaluation.rawScore}`,
    submittedAt,
  };
}

export function computeHeistPayout(resolution: StubResolutionRecord, contrabandHoldCount = 0): HeistPayout {
  const tierBase: Record<HeistPayout['tier'], number> = {
    tier0_baseline: 60,
    tier1_favorable: 140,
    tier2_clutch: 260,
    tier3_miracle: 460,
  };
  const variance = hashFloat(resolution.outcomeHash, 'heist:payout-variance');
  const contrabandBonus = Math.max(0, contrabandHoldCount) * 80;
  const credits = Math.round((tierBase[resolution.selectedTier] + contrabandBonus) * (0.85 + variance * 0.3));
  const heatDelta = Math.round(clamp(18 - variance * 14 + (resolution.selectedTier === 'tier3_miracle' ? 8 : 0), 2, 32));
  return {
    credits,
    heatDelta,
    contrabandDelta: resolution.selectedTier === 'tier0_baseline' ? -1 : resolution.selectedTier === 'tier2_clutch' || resolution.selectedTier === 'tier3_miracle' ? 1 : 0,
    tier: resolution.selectedTier,
    outcomeHash: resolution.outcomeHash,
  };
}

export async function resolveHeistStub(input: {
  vault: StubVault;
  stubId: string;
  submission?: BlindSkillSubmission;
  contrabandHoldCount?: number;
  resolvedAt?: string;
}): Promise<{ resolution: StubResolutionRecord; payout: HeistPayout }> {
  const resolution = await input.vault.resolveStub(input.stubId, input.submission, input.resolvedAt);
  return {
    resolution,
    payout: computeHeistPayout(resolution, input.contrabandHoldCount ?? 0),
  };
}
