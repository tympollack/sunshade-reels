import type { DirectorTimelinePlan, DramaScoreBreakdown } from '@digitalcanopy/dramacast';
import { createDirectorTimelineFromTrajectory } from '@digitalcanopy/dramacast';
import type { BlindSkillSubmission, RollTrajectoryStep } from '@digitalcanopy/reels-engine';
import {
  MemoryStubAdapter,
  StubVault,
  generateRollPool,
  resolveBlindCheckSubSeed,
} from '@digitalcanopy/reels-engine';
import type { CabinetBridge, CabinetRewardGrant } from '../shared/cabinet';
import { clamp, hashFloat } from '../shared/deterministic';
import {
  createInitialWarState,
  evaluateWarCabinetRewards,
  prepareBlindShuffleRoll,
  runAutoClash,
  shuffleWarDeck,
  warSecondWindManifest,
  type ShufflePerformance,
  type WarAutoClashResult,
  type WarState,
} from '../cartridges/war-second-wind';
import {
  bankHighStakesHeist,
  buildStarChartVectorScene,
  computeHeistPayout,
  createHeistSkillSubmission,
  createInitialSmugglerState,
  evaluateEcmFrequencyLock,
  evaluateSmugglerCabinetRewards,
  evaluateWarpSpoolTriage,
  generateStarChart,
  generateWarpPrompts,
  isBankableHeistRoll,
  nodeById,
  resolveHeistStub,
  resolveTacticalForceRoll,
  sectorSmugglerManifest,
  type HeistPayout,
  type SectorSmugglerSnapshot,
  type SmugglerState,
  type StarChart,
  type TacticalAction,
  type VectorScene,
} from '../cartridges/sector-smuggler';

export interface CartridgeSimulationConfig {
  rootSeed: string;
  matchId: string;
  playerId: string;
  rollCount?: number;
  shufflePerformance?: ShufflePerformance;
  baseSkillRatio?: number;
  cabinetBridge?: CabinetBridge;
}

export interface CartridgeSimulationResult<TArtifact> {
  cartridgeId: string;
  matchId: string;
  playerId: string;
  steps: RollTrajectoryStep[];
  breakdowns: DramaScoreBreakdown[];
  timeline: DirectorTimelinePlan;
  cabinetGrant: CabinetRewardGrant;
  artifact: TArtifact;
}

export interface WarSimulationArtifact {
  initialState: WarState;
  clash: WarAutoClashResult;
  shuffleTier: string;
  shuffleScore: number;
}

function defaultShufflePerformance(): ShufflePerformance {
  const timestamps = [0];
  for (let i = 1; i < 10; i++) timestamps.push(i * 145 + (i % 2 === 0 ? 8 : -5));
  return { minigameId: 'blind-overhand-shuffle', timestampsMs: timestamps };
}

function syntheticSubmission(cartridgePrefix: string, rollIndex: number, ratio: number): BlindSkillSubmission {
  const rawScore = Math.round(clamp(ratio, 0, 1) * 100);
  return {
    rollIndex,
    minigameId: `${cartridgePrefix}-auto-check`,
    rawScore,
    maxScore: 100,
    clientSignature: `${cartridgePrefix}:${rollIndex}:${rawScore}`,
    submittedAt: new Date(0).toISOString(),
  };
}

function chooseLowSecondWindDiscards(offeredCardIds: readonly string[]): readonly string[] {
  return offeredCardIds
    .filter((id) => !id.includes('joker'))
    .map((id) => {
      const rank = Number(id.split('-').pop());
      return { id, rank: Number.isFinite(rank) ? rank : 99 };
    })
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 2)
    .map((entry) => entry.id);
}

export async function simulateWarSecondWindCartridge(
  config: CartridgeSimulationConfig
): Promise<CartridgeSimulationResult<WarSimulationArtifact>> {
  const performance = config.shufflePerformance ?? defaultShufflePerformance();
  const blindShuffle = await prepareBlindShuffleRoll(
    config.rootSeed,
    config.matchId,
    performance,
    warSecondWindManifest.eventTags
  );
  const deck = shuffleWarDeck(blindShuffle.check.selectedSubSeed, performance.minigameId);
  const initialState = createInitialWarState(deck, blindShuffle.check.selectedSubSeed);
  const clash = runAutoClash(initialState, {
    maxSteps: 2400,
    chooseSecondWindDiscards: chooseLowSecondWindDiscards,
  });

  const rollCount = Math.max(1, Math.floor(config.rollCount ?? 15));
  const pool = await generateRollPool(config.rootSeed, config.matchId, rollCount, {
    cartridgeId: warSecondWindManifest.cartridgeId,
    eventCatalog: warSecondWindManifest.eventTags,
    highStakesThreshold: 0.3,
  });
  const baseRatio = config.baseSkillRatio ?? blindShuffle.score.normalizedRatio;
  const steps: RollTrajectoryStep[] = [];
  const events = clash.events.slice(0, rollCount);
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    const roll = pool.rolls[i];
    const ratio = clamp(baseRatio + (hashFloat(config.rootSeed, `wsw:skill:${i}`) - 0.5) * 0.18, 0, 1);
    const check = await resolveBlindCheckSubSeed(roll, syntheticSubmission('wsw', roll.index, ratio));
    steps.push({
      rollIndex: roll.index,
      winProbability: event.winProbability,
      selectedTier: check.selectedTier,
      selectedSubSeed: check.selectedSubSeed,
      normalizedSkillRatio: check.normalizedRatio,
      isDoubleOneMisfire: check.isDoubleOneMisfire,
      isBlindCheckRecovery: event.type === 'second-wind',
      score: Math.max(0, event.p1Cards - event.p2Cards + 54),
      boardState: {
        round: event.round,
        phase: clash.state.phase,
        warDepth: clash.state.maxWarChainDepth,
        potSize: event.potSize,
        p1Cards: event.p1Cards,
        p2Cards: event.p2Cards,
        eventType: event.type,
      },
    });
  }

  const directed = createDirectorTimelineFromTrajectory(steps, {
    matchId: config.matchId,
    cartridgeId: warSecondWindManifest.cartridgeId,
    dramaWeights: warSecondWindManifest.dramaWeights,
    supportsPresencePiP: warSecondWindManifest.supportsPresencePiP,
  });
  const cabinetGrant = evaluateWarCabinetRewards({
    playerId: config.playerId,
    matchId: config.matchId,
    rootSeed: config.rootSeed,
    state: clash.state,
    steps,
  });
  await config.cabinetBridge?.grantRewards(cabinetGrant);

  return {
    cartridgeId: warSecondWindManifest.cartridgeId,
    matchId: config.matchId,
    playerId: config.playerId,
    steps,
    breakdowns: directed.breakdowns,
    timeline: directed.plan,
    cabinetGrant,
    artifact: {
      initialState,
      clash,
      shuffleTier: blindShuffle.check.selectedTier,
      shuffleScore: blindShuffle.score.rawScore,
    },
  };
}

export interface SmugglerSimulationArtifact extends SectorSmugglerSnapshot {
  scene: VectorScene;
  heistPayouts: HeistPayout[];
  vault: StubVault;
}

function chooseTacticalAction(state: SmugglerState, chart: StarChart, rollIndex: number): TacticalAction {
  const node = nodeById(chart, state.nodeId);
  if (!state.renegadePivotUsed && (state.hullIntegrity <= 35 || state.logisticsTether >= 75)) {
    return { type: 'renegade-pivot', forcePoints: Math.min(8, state.tacticalForce + 2) };
  }
  const forcePoints = Math.max(2, Math.min(9, state.tacticalForce + (rollIndex % 3) - 1));
  if (node.type === 'customs' || node.type === 'nebula') return { type: 'evade', forcePoints };
  if (node.type === 'heist' || node.type === 'syndicate') return { type: 'overload', forcePoints };
  return { type: 'escort', forcePoints };
}

export async function simulateSectorSmugglerCartridge(
  config: CartridgeSimulationConfig
): Promise<CartridgeSimulationResult<SmugglerSimulationArtifact>> {
  const chart = generateStarChart(`${config.rootSeed}:${config.matchId}:star-chart`);
  let state = createInitialSmugglerState(chart);
  const vault = new StubVault(new MemoryStubAdapter());
  const rollCount = Math.max(1, Math.floor(config.rollCount ?? 15));
  const pool = await generateRollPool(config.rootSeed, config.matchId, rollCount, {
    cartridgeId: sectorSmugglerManifest.cartridgeId,
    eventCatalog: sectorSmugglerManifest.eventTags,
    highStakesThreshold: 0.35,
  });
  const baseRatio = config.baseSkillRatio ?? 0.68;
  const steps: RollTrajectoryStep[] = [];
  const heistPayouts: HeistPayout[] = [];

  for (let i = 0; i < pool.rolls.length && state.status === 'running'; i++) {
    const roll = pool.rolls[i];
    const ratio = clamp(baseRatio + (hashFloat(config.rootSeed, `smug:skill:${i}`) - 0.5) * 0.2, 0, 1);
    const check = await resolveBlindCheckSubSeed(roll, syntheticSubmission('smug', roll.index, ratio));
    const action = chooseTacticalAction(state, chart, roll.index);
    const resolution = resolveTacticalForceRoll(state, chart, roll, check, action);
    state = resolution.state;

    if (isBankableHeistRoll(roll) && (roll.eventTag === 'SYNDICATE_DROP' || roll.eventTag === 'JACKPOT_VAULT')) {
      const stub = await bankHighStakesHeist({ vault, matchId: config.matchId, roll });
      const ecmEvaluation = evaluateEcmFrequencyLock(
        {
          holdDurationMs: 1200,
          samples: Array.from({ length: 8 }, (_, sampleIndex) => ({
            frequency: 100 + ratio * 8,
            phase: 1 + ratio * 0.2,
            timestampMs: sampleIndex * 120,
          })),
        },
        { frequency: 100 + ratio * 8, phase: 1 + ratio * 0.2, toleranceFrequency: 6, tolerancePhase: 0.25 }
      );
      const heist = await resolveHeistStub({
        vault,
        stubId: stub.stubId,
        submission: createHeistSkillSubmission(ecmEvaluation, roll.index),
        contrabandHoldCount: state.contrabandHoldCount,
        resolvedAt: new Date(0).toISOString(),
      });
      heistPayouts.push(heist.payout);
      state.score += heist.payout.credits;
      state.heat = clamp(state.heat + heist.payout.heatDelta, 0, 100);
      state.contrabandHoldCount = Math.max(0, state.contrabandHoldCount + heist.payout.contrabandDelta);
    }

    steps.push({
      rollIndex: roll.index,
      winProbability: resolution.winProbability,
      selectedTier: check.selectedTier,
      selectedSubSeed: check.selectedSubSeed,
      normalizedSkillRatio: check.normalizedRatio,
      isDoubleOneMisfire: check.isDoubleOneMisfire,
      isBlindCheckRecovery: resolution.renegadePivotTriggered,
      contrabandHoldCount: state.contrabandHoldCount,
      hullIntegrity: state.hullIntegrity,
      score: state.score,
      boardState: {
        nodeId: state.nodeId,
        nodeType: nodeById(chart, state.nodeId).type,
        logisticsTether: state.logisticsTether,
        heat: state.heat,
        tacticalForce: state.tacticalForce,
        action: action.type,
        success: resolution.success,
        overextended: resolution.overextended,
      },
    });
  }

  const snapshot: SectorSmugglerSnapshot = { chart, state };
  const directed = createDirectorTimelineFromTrajectory(steps, {
    matchId: config.matchId,
    cartridgeId: sectorSmugglerManifest.cartridgeId,
    dramaWeights: sectorSmugglerManifest.dramaWeights,
    supportsPresencePiP: sectorSmugglerManifest.supportsPresencePiP,
  });
  const cabinetGrant = evaluateSmugglerCabinetRewards({
    playerId: config.playerId,
    matchId: config.matchId,
    rootSeed: config.rootSeed,
    state,
    steps,
  });
  await config.cabinetBridge?.grantRewards(cabinetGrant);

  return {
    cartridgeId: sectorSmugglerManifest.cartridgeId,
    matchId: config.matchId,
    playerId: config.playerId,
    steps,
    breakdowns: directed.breakdowns,
    timeline: directed.plan,
    cabinetGrant,
    artifact: {
      ...snapshot,
      scene: buildStarChartVectorScene(chart, state),
      heistPayouts,
      vault,
    },
  };
}

export function createExampleWarpEvaluation(seed: string) {
  const prompts = generateWarpPrompts(seed, 5);
  const events = prompts.map((prompt) => ({
    promptIndex: prompt.promptIndex,
    action: prompt.requiredAction,
    timestampMs: prompt.triggerMs + 120,
    spoolLoad: 0.62,
    heat: 0.42,
    alignment: 0.74,
  }));
  return evaluateWarpSpoolTriage(events, prompts);
}

export { computeHeistPayout };
