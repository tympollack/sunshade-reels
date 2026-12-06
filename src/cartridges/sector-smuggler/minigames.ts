import { clamp, hashFloat, round2 } from '../../shared/deterministic';
import type {
  EcmFrequencyLockInput,
  EcmTarget,
  MinigameEvaluation,
  WarpPrompt,
  WarpTriageActionType,
  WarpTriageInputEvent,
} from './types';

export function deriveEcmTarget(seed: string): EcmTarget {
  return {
    frequency: round2(42 + hashFloat(seed, 'ecm:frequency') * 118),
    phase: round2(hashFloat(seed, 'ecm:phase') * Math.PI * 2),
    toleranceFrequency: round2(4.5 + hashFloat(seed, 'ecm:tol-frequency') * 3),
    tolerancePhase: round2(0.18 + hashFloat(seed, 'ecm:tol-phase') * 0.16),
  };
}

function phaseDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % (Math.PI * 2);
  return Math.min(diff, Math.PI * 2 - diff);
}

export function evaluateEcmFrequencyLock(input: EcmFrequencyLockInput, target: EcmTarget): MinigameEvaluation {
  if (input.samples.length === 0) {
    return {
      minigameId: 'blind-ecm-frequency-lock',
      rawScore: 0,
      maxScore: 100,
      normalizedRatio: 0,
      breakdown: { acquisition: 0, stability: 0, hold: 0 },
    };
  }

  let errorSum = 0;
  let lockedSamples = 0;
  let longestLock = 0;
  let currentLock = 0;
  for (const sample of input.samples) {
    const frequencyError = Math.abs(sample.frequency - target.frequency) / target.toleranceFrequency;
    const phaseError = phaseDistance(sample.phase, target.phase) / target.tolerancePhase;
    const combined = frequencyError * 0.62 + phaseError * 0.38;
    errorSum += combined;
    const locked = frequencyError <= 1 && phaseError <= 1;
    if (locked) {
      lockedSamples += 1;
      currentLock += 1;
      longestLock = Math.max(longestLock, currentLock);
    } else {
      currentLock = 0;
    }
  }

  const meanError = errorSum / input.samples.length;
  const acquisition = clamp(1 - meanError / 2.2, 0, 1) * 42;
  const stability = clamp(lockedSamples / input.samples.length, 0, 1) * 34;
  const expectedHoldMs = Math.max(400, input.samples.length * 120);
  const hold = clamp(input.holdDurationMs / expectedHoldMs, 0, 1) * 14 + clamp(longestLock / input.samples.length, 0, 1) * 10;
  const rawScore = round2(acquisition + stability + hold);
  return {
    minigameId: 'blind-ecm-frequency-lock',
    rawScore,
    maxScore: 100,
    normalizedRatio: clamp(rawScore / 100, 0, 1),
    breakdown: { acquisition: round2(acquisition), stability: round2(stability), hold: round2(hold) },
  };
}

const ACTIONS: readonly WarpTriageActionType[] = ['throttle', 'cool', 'align'];

export function generateWarpPrompts(seed: string, count = 6, firstTriggerMs = 900, spacingMs = 720): WarpPrompt[] {
  const safeCount = Math.max(1, Math.floor(count));
  return Array.from({ length: safeCount }, (_, promptIndex) => {
    const requiredAction = ACTIONS[Math.floor(hashFloat(seed, `warp:action:${promptIndex}`) * ACTIONS.length)];
    const triggerMs = firstTriggerMs + promptIndex * spacingMs + Math.floor(hashFloat(seed, `warp:jitter:${promptIndex}`) * 180);
    return {
      promptIndex,
      requiredAction,
      triggerMs,
      deadlineMs: triggerMs + 520,
    };
  });
}

export function evaluateWarpSpoolTriage(inputEvents: readonly WarpTriageInputEvent[], prompts: readonly WarpPrompt[]): MinigameEvaluation {
  if (prompts.length === 0) {
    return {
      minigameId: 'dynamic-warp-spool-triage',
      rawScore: 0,
      maxScore: 100,
      normalizedRatio: 0,
      breakdown: { response: 0, correctAction: 0, vectorBalance: 0 },
    };
  }

  let correctActionPoints = 0;
  let responsePoints = 0;
  let balancePoints = 0;
  for (const prompt of prompts) {
    const event = inputEvents
      .filter((candidate) => candidate.promptIndex === prompt.promptIndex)
      .sort((a, b) => a.timestampMs - b.timestampMs)[0];
    if (!event) continue;
    if (event.action === prompt.requiredAction) correctActionPoints += 1;
    const latency = event.timestampMs - prompt.triggerMs;
    if (latency >= 0 && latency <= prompt.deadlineMs - prompt.triggerMs) {
      responsePoints += 1 - latency / (prompt.deadlineMs - prompt.triggerMs);
    }
    const loadSafe = event.spoolLoad >= 0.35 && event.spoolLoad <= 0.88;
    const heatSafe = event.heat <= 0.78;
    const aligned = event.alignment >= 0.45;
    balancePoints += ((loadSafe ? 1 : 0) + (heatSafe ? 1 : 0) + (aligned ? 1 : 0)) / 3;
  }

  const correct = (correctActionPoints / prompts.length) * 42;
  const response = (responsePoints / prompts.length) * 34;
  const vectorBalance = (balancePoints / prompts.length) * 24;
  const rawScore = round2(correct + response + vectorBalance);
  return {
    minigameId: 'dynamic-warp-spool-triage',
    rawScore,
    maxScore: 100,
    normalizedRatio: clamp(rawScore / 100, 0, 1),
    breakdown: { correctAction: round2(correct), response: round2(response), vectorBalance: round2(vectorBalance) },
  };
}
