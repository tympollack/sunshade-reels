import type { BlindCheckResult, DeterministicRoll, SubSeedTier } from '@digitalcanopy/reels-engine';
import { clamp, hashFloat, round2, stableJsonClone } from '../../shared/deterministic';
import { nodeById, outgoingEdges } from './starChart';
import type { SmugglerState, StarChart, TacticalAction, TacticalResolution } from './types';

const TIER_MODIFIERS: Record<SubSeedTier, number> = {
  tier0_baseline: -0.08,
  tier1_favorable: 0.02,
  tier2_clutch: 0.1,
  tier3_miracle: 0.2,
};

const TIER_REWARD_MULTIPLIERS: Record<SubSeedTier, number> = {
  tier0_baseline: 0.65,
  tier1_favorable: 1,
  tier2_clutch: 1.25,
  tier3_miracle: 1.65,
};

export function createInitialSmugglerState(chart: StarChart): SmugglerState {
  return {
    nodeId: chart.startNodeId,
    hullIntegrity: 100,
    maxHullIntegrity: 100,
    tacticalForce: 5,
    logisticsTether: 12,
    heat: 0,
    contrabandHoldCount: 0,
    score: 0,
    visitedNodeIds: [chart.startNodeId],
    renegadePivotUsed: false,
    status: 'running',
    log: ['Cartridge inserted at the fringe berth.'],
  };
}

export function computeSmugglerWinProbability(state: SmugglerState, chart: StarChart): number {
  const node = nodeById(chart, state.nodeId);
  const progress = node.layer / 4;
  const hullFactor = state.hullIntegrity / state.maxHullIntegrity;
  const contrabandFactor = Math.min(0.1, state.contrabandHoldCount * 0.025);
  const pivotFactor = state.renegadePivotUsed ? 0.04 : 0;
  const raw =
    0.12 +
    progress * 0.42 +
    hullFactor * 0.28 +
    contrabandFactor +
    pivotFactor -
    (state.logisticsTether / 100) * 0.2 -
    (state.heat / 100) * 0.14;
  return round2(clamp(raw, 0.01, 0.99));
}

function actionProfile(action: TacticalAction): { baseChance: number; forceScale: number; rewardMultiplier: number; heatMultiplier: number } {
  const force = clamp(action.forcePoints, 0, 10);
  switch (action.type) {
    case 'escort':
      return { baseChance: 0.55, forceScale: force * 0.027, rewardMultiplier: 1, heatMultiplier: 1 };
    case 'evade':
      return { baseChance: 0.64, forceScale: force * 0.018, rewardMultiplier: 0.75, heatMultiplier: 0.65 };
    case 'overload':
      return { baseChance: 0.43, forceScale: force * 0.034, rewardMultiplier: 1.45, heatMultiplier: 1.35 };
    case 'renegade-pivot':
      return { baseChance: 0.5, forceScale: force * 0.025, rewardMultiplier: 1.1, heatMultiplier: 0.8 };
  }
}

function appendLog(state: SmugglerState, entry: string): void {
  state.log.push(entry);
  if (state.log.length > 80) state.log.splice(0, state.log.length - 80);
}

export function resolveTacticalForceRoll(
  inputState: SmugglerState,
  chart: StarChart,
  roll: DeterministicRoll,
  check: BlindCheckResult,
  action: TacticalAction
): TacticalResolution {
  const state = stableJsonClone(inputState);
  if (state.status !== 'running') {
    throw new Error(`Cannot resolve tactical roll while smuggler run is ${state.status}.`);
  }

  const node = nodeById(chart, state.nodeId);
  const profile = actionProfile(action);
  const tierModifier = TIER_MODIFIERS[check.selectedTier];
  let renegadePivotTriggered = false;

  if (action.type === 'renegade-pivot') {
    if (state.renegadePivotUsed) {
      throw new Error('Renegade comeback pivot has already been used this run.');
    }
    const currentWinProbability = computeSmugglerWinProbability(state, chart);
    if (currentWinProbability > 0.24 && state.hullIntegrity > 35 && state.logisticsTether < 75) {
      throw new Error('Renegade comeback pivot is only available under critical pressure.');
    }
    state.renegadePivotUsed = true;
    renegadePivotTriggered = true;
    state.hullIntegrity = Math.min(state.maxHullIntegrity, state.hullIntegrity + 16);
    state.logisticsTether = Math.max(18, state.logisticsTether - 46);
    state.heat = Math.max(0, state.heat - 24);
    state.tacticalForce = Math.min(10, state.tacticalForce + 2);
    appendLog(state, 'Renegade pivot: the crew cuts the tether, dumps trace cargo, and burns a hidden rescue cache.');
  }

  const successChance = round2(
    clamp(profile.baseChance + profile.forceScale + tierModifier - node.risk * 0.42 - state.heat * 0.0018, 0.04, 0.96)
  );
  const outcomeRoll = hashFloat(check.selectedSubSeed, `tactical:${roll.index}:${state.nodeId}:${action.type}`);
  const success = outcomeRoll < successChance;
  const rewardMultiplier = TIER_REWARD_MULTIPLIERS[check.selectedTier] * profile.rewardMultiplier;

  const tetherBefore = state.logisticsTether;
  const tetherRisk = round2(clamp((tetherBefore + node.tetherCost + state.contrabandHoldCount * 3) / 130, 0, 1));
  state.logisticsTether = round2(
    clamp(state.logisticsTether + node.tetherCost + state.contrabandHoldCount * 2 - action.forcePoints * 1.6, 0, 140)
  );

  let scoreDelta = 0;
  if (success) {
    scoreDelta = Math.round(node.reward * rewardMultiplier);
    state.score += scoreDelta;
    state.heat = round2(Math.max(0, state.heat + 8 * profile.heatMultiplier - action.forcePoints * 1.2));
    if (node.type === 'heist' || node.type === 'syndicate') state.contrabandHoldCount += 1;
    if (node.type === 'salvage') state.hullIntegrity = Math.min(state.maxHullIntegrity, state.hullIntegrity + 8);
    state.tacticalForce = clamp(state.tacticalForce + 1 - Math.ceil(action.forcePoints / 4), 0, 10);
  } else {
    const hullDamage = Math.round(8 + node.risk * 22 + (check.selectedTier === 'tier0_baseline' ? 7 : 0));
    state.hullIntegrity = Math.max(0, state.hullIntegrity - hullDamage);
    state.heat = round2(Math.min(100, state.heat + 16 * profile.heatMultiplier));
    state.tacticalForce = clamp(state.tacticalForce - Math.ceil(action.forcePoints / 3), 0, 10);
    scoreDelta = -Math.round(20 + node.risk * 40);
    state.score = Math.max(0, state.score + scoreDelta);
  }

  const overextended = state.logisticsTether >= 100;
  if (overextended) {
    const penalty = state.contrabandHoldCount > 0 ? 1 : 0;
    state.contrabandHoldCount = Math.max(0, state.contrabandHoldCount - penalty);
    state.hullIntegrity = Math.max(0, state.hullIntegrity - 12);
    state.logisticsTether = 72;
    appendLog(state, 'Logistics tether overextended: cargo is sacrificed and the hull takes a snapping recoil hit.');
  }

  let advancedToNodeId: string | null = null;
  if (success && state.hullIntegrity > 0) {
    const options = outgoingEdges(chart, state.nodeId);
    if (node.type === 'extraction' || options.length === 0) {
      state.status = 'extracted';
      state.score += 220 + state.contrabandHoldCount * 120;
    } else {
      const edgeIndex = Math.floor(hashFloat(check.selectedSubSeed, `route:${roll.index}:${state.nodeId}`) * options.length);
      const edge = options[Math.min(options.length - 1, edgeIndex)];
      advancedToNodeId = edge.to;
      state.nodeId = edge.to;
      if (!state.visitedNodeIds.includes(edge.to)) state.visitedNodeIds.push(edge.to);
      if (edge.to === chart.extractionNodeId) {
        state.status = 'extracted';
        const extractionBonus = 220 + state.contrabandHoldCount * 120;
        state.score += extractionBonus;
        scoreDelta += extractionBonus;
      }
    }
  }

  if (state.hullIntegrity <= 0) {
    state.status = 'destroyed';
  }

  const tierLabel = check.selectedTier.replace('tier', 'T');
  const logEntry = success
    ? `${node.type.toUpperCase()} cleared by ${action.type} force ${action.forcePoints} (${tierLabel}); score +${scoreDelta}.`
    : `${node.type.toUpperCase()} repelled the crew (${tierLabel}); hull ${state.hullIntegrity}.`;
  appendLog(state, logEntry);

  return {
    state,
    success,
    advancedToNodeId,
    outcomeRoll: round2(outcomeRoll),
    successChance,
    tierModifier,
    tetherRisk,
    overextended,
    renegadePivotTriggered,
    scoreDelta,
    winProbability: computeSmugglerWinProbability(state, chart),
    eventTag: roll.eventTag,
    logEntry,
  };
}
