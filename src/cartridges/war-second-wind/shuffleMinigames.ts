import type { BlindCheckResult, BlindSkillSubmission, DeterministicRoll } from '@digitalcanopy/reels-engine';
import { generateDeterministicRoll, resolveBlindCheckSubSeed } from '@digitalcanopy/reels-engine';
import { clamp, round2 } from '../../shared/deterministic';

export type ShuffleMinigameId =
  | 'blind-overhand-shuffle'
  | 'blind-bridge-shuffle'
  | 'ccg-star-pattern-rhythm';

export interface RhythmPoint {
  x: number;
  y: number;
  timestampMs: number;
}

export interface ShufflePerformance {
  minigameId: ShuffleMinigameId;
  timestampsMs: number[];
  points?: RhythmPoint[];
  metadata?: Record<string, unknown>;
}

export interface MinigameScore {
  minigameId: string;
  rawScore: number;
  maxScore: number;
  normalizedRatio: number;
  breakdown: Record<string, number>;
}

function intervalStats(timestampsMs: readonly number[]): { mean: number; variance: number; count: number } {
  if (timestampsMs.length < 2) return { mean: 0, variance: 0, count: 0 };
  const intervals: number[] = [];
  for (let i = 1; i < timestampsMs.length; i++) {
    intervals.push(Math.max(0, timestampsMs[i] - timestampsMs[i - 1]));
  }
  const mean = intervals.reduce((a, b) => a + b, 0) / intervals.length;
  const variance = intervals.reduce((sum, value) => sum + (value - mean) ** 2, 0) / intervals.length;
  return { mean, variance, count: intervals.length };
}

export function scoreOverhandShuffle(performance: ShufflePerformance): MinigameScore {
  const stats = intervalStats(performance.timestampsMs);
  const expected = 145;
  const coverage = clamp(stats.count / 9, 0, 1) * 35;
  const tempoError = Math.abs(stats.mean - expected) / expected;
  const tempo = clamp(1 - tempoError, 0, 1) * 35;
  const consistency = clamp(1 - Math.sqrt(stats.variance) / 90, 0, 1) * 30;
  const rawScore = round2(coverage + tempo + consistency);
  return {
    minigameId: performance.minigameId,
    rawScore,
    maxScore: 100,
    normalizedRatio: clamp(rawScore / 100, 0, 1),
    breakdown: { coverage: round2(coverage), tempo: round2(tempo), consistency: round2(consistency) },
  };
}

export function scoreBridgeShuffle(performance: ShufflePerformance): MinigameScore {
  const stats = intervalStats(performance.timestampsMs);
  const alternating = performance.timestampsMs.length >= 8 ? 30 : (performance.timestampsMs.length / 8) * 30;
  const idealCascade = 92;
  const cascade = clamp(1 - Math.abs(stats.mean - idealCascade) / idealCascade, 0, 1) * 30;
  const releaseSpread = stats.count > 0 ? clamp(1 - Math.sqrt(stats.variance) / 120, 0, 1) * 25 : 0;
  const finishControl = stats.count >= 7 ? 15 : (stats.count / 7) * 15;
  const rawScore = round2(alternating + cascade + releaseSpread + finishControl);
  return {
    minigameId: performance.minigameId,
    rawScore,
    maxScore: 100,
    normalizedRatio: clamp(rawScore / 100, 0, 1),
    breakdown: {
      alternating: round2(alternating),
      cascade: round2(cascade),
      releaseSpread: round2(releaseSpread),
      finishControl: round2(finishControl),
    },
  };
}

function angleOf(point: RhythmPoint): number {
  return Math.atan2(point.y - 0.5, point.x - 0.5);
}

export function scoreStarPatternRhythm(performance: ShufflePerformance): MinigameScore {
  const points = performance.points ?? [];
  const stats = intervalStats(performance.timestampsMs);
  const expectedPoints = 5;
  const coverage = clamp(points.length / expectedPoints, 0, 1) * 30;
  let angularAccuracy = 0;
  if (points.length > 0) {
    const angles = points.map(angleOf).sort((a, b) => a - b);
    let largestGap = 0;
    for (let i = 0; i < angles.length; i++) {
      const next = i === angles.length - 1 ? angles[0] + Math.PI * 2 : angles[i + 1];
      largestGap = Math.max(largestGap, next - angles[i]);
    }
    const starCoverage = clamp((Math.PI * 2 - largestGap) / Math.PI, 0, 1);
    const radialError = points.reduce((sum, p) => {
      const radius = Math.hypot(p.x - 0.5, p.y - 0.5);
      return sum + Math.abs(radius - 0.38);
    }, 0) / points.length;
    angularAccuracy = starCoverage * 25 + clamp(1 - radialError / 0.22, 0, 1) * 15;
  }
  const rhythm = clamp(1 - Math.abs(stats.mean - 260) / 260, 0, 1) * 20;
  const consistency = clamp(1 - Math.sqrt(stats.variance) / 160, 0, 1) * 10;
  const rawScore = round2(coverage + angularAccuracy + rhythm + consistency);
  return {
    minigameId: performance.minigameId,
    rawScore,
    maxScore: 100,
    normalizedRatio: clamp(rawScore / 100, 0, 1),
    breakdown: {
      coverage: round2(coverage),
      angularAccuracy: round2(angularAccuracy),
      rhythm: round2(rhythm),
      consistency: round2(consistency),
    },
  };
}

export function scoreShufflePerformance(performance: ShufflePerformance): MinigameScore {
  switch (performance.minigameId) {
    case 'blind-overhand-shuffle':
      return scoreOverhandShuffle(performance);
    case 'blind-bridge-shuffle':
      return scoreBridgeShuffle(performance);
    case 'ccg-star-pattern-rhythm':
      return scoreStarPatternRhythm(performance);
  }
}

export function toBlindSkillSubmission(
  score: MinigameScore,
  rollIndex: number,
  submittedAt = new Date().toISOString()
): BlindSkillSubmission {
  return {
    rollIndex,
    minigameId: score.minigameId,
    rawScore: score.rawScore,
    maxScore: score.maxScore,
    clientSignature: `wsw-shuffle:${score.minigameId}:${rollIndex}:${score.rawScore}`,
    submittedAt,
  };
}

export async function prepareBlindShuffleRoll(
  rootSeed: string,
  matchId: string,
  performance: ShufflePerformance,
  eventCatalog: readonly string[]
): Promise<{ roll: DeterministicRoll; score: MinigameScore; check: BlindCheckResult }> {
  const roll = await generateDeterministicRoll(rootSeed, matchId, 0, { eventCatalog });
  const score = scoreShufflePerformance(performance);
  const check = await resolveBlindCheckSubSeed(roll, toBlindSkillSubmission(score, roll.index));
  return { roll, score, check };
}
