import { describe, expect, it } from 'vitest';
import { validateCartridgeManifest } from '@digitalcanopy/dramacast';
import {
  MemoryStubAdapter,
  StubVault,
  generateDeterministicRoll,
  resolveBlindCheckSubSeed,
  type BlindSkillSubmission,
} from '@digitalcanopy/reels-engine';
import {
  bankHighStakesHeist,
  buildStarChartVectorScene,
  createInitialSmugglerState,
  deriveEcmTarget,
  evaluateEcmFrequencyLock,
  evaluateWarpSpoolTriage,
  generateStarChart,
  generateWarpPrompts,
  nodeById,
  outgoingEdges,
  resolveHeistStub,
  resolveTacticalForceRoll,
  sectorSmugglerManifest,
  validateStarChart,
} from '../src/cartridges/sector-smuggler';

async function checkFor(roll: Awaited<ReturnType<typeof generateDeterministicRoll>>, ratio = 0.8) {
  const submission: BlindSkillSubmission = {
    rollIndex: roll.index,
    minigameId: 'test-skill',
    rawScore: ratio * 100,
    maxScore: 100,
    clientSignature: `test:${roll.index}`,
    submittedAt: new Date(0).toISOString(),
  };
  return resolveBlindCheckSubSeed(roll, submission);
}

describe('sector smuggler cartridge manifest and deterministic star-chart generator', () => {
  it('validates the authored cartridge manifest', () => {
    expect(() => validateCartridgeManifest(sectorSmugglerManifest)).not.toThrow();
    expect(sectorSmugglerManifest.metadata?.ruleset).toMatchObject({
      branchingForwardDag: true,
      renegadePivotOncePerRun: true,
      bankableHighStakesHeists: true,
    });
  });

  it('generates deterministic 7-9 node branching charts with reachable extraction', () => {
    const first = generateStarChart('seed-chart-a');
    const second = generateStarChart('seed-chart-a');
    expect(first).toEqual(second);
    expect(first.nodeCount).toBeGreaterThanOrEqual(7);
    expect(first.nodeCount).toBeLessThanOrEqual(9);
    expect(validateStarChart(first)).toEqual([]);
    expect(first.nodes.some((node) => outgoingEdges(first, node.id).length >= 2)).toBe(true);
  });

  it('builds deterministic WebGL-ready vector scene data', () => {
    const chart = generateStarChart('seed-chart-scene');
    const state = createInitialSmugglerState(chart);
    const first = buildStarChartVectorScene(chart, state);
    const second = buildStarChartVectorScene(chart, state);
    expect(first.edgeVertices).toEqual(second.edgeVertices);
    expect(first.nodeVertices.length / 6).toBe(chart.nodeCount);
    expect(first.labels).toHaveLength(chart.nodeCount);
  });
});

describe('sector smuggler tactical force rolls and risk systems', () => {
  it('resolves tactical rolls deterministically through the same seed chain', async () => {
    const chart = generateStarChart('seed-tactics');
    const state = createInitialSmugglerState(chart);
    const roll = await generateDeterministicRoll('root', 'match-tactics', 0, { eventCatalog: sectorSmugglerManifest.eventTags });
    const check = await checkFor(roll, 0.9);
    const first = resolveTacticalForceRoll(state, chart, roll, check, { type: 'escort', forcePoints: 6 });
    const second = resolveTacticalForceRoll(state, chart, roll, check, { type: 'escort', forcePoints: 6 });
    expect(first).toEqual(second);
    expect(first.successChance).toBeGreaterThan(0);
    expect(first.state.log.length).toBeGreaterThan(state.log.length);
  });

  it('enforces once-per-run renegade comeback pivot pressure gates', async () => {
    const chart = generateStarChart('seed-pivot');
    const state = createInitialSmugglerState(chart);
    state.hullIntegrity = 20;
    const roll = await generateDeterministicRoll('root', 'match-pivot', 0, { eventCatalog: sectorSmugglerManifest.eventTags });
    const check = await checkFor(roll, 0.75);
    const pivot = resolveTacticalForceRoll(state, chart, roll, check, { type: 'renegade-pivot', forcePoints: 6 });
    expect(pivot.renegadePivotTriggered).toBe(true);
    expect(pivot.state.renegadePivotUsed).toBe(true);
    expect(() => resolveTacticalForceRoll(pivot.state, chart, roll, check, { type: 'renegade-pivot', forcePoints: 6 })).toThrow(/already been used/);
  });

  it('penalizes logistics tether overextension deterministically', async () => {
    const chart = generateStarChart('seed-overextension');
    const riskyNode = chart.nodes.find((node) => node.tetherCost >= 20) ?? chart.nodes[1];
    const state = createInitialSmugglerState(chart);
    state.nodeId = riskyNode.id;
    state.logisticsTether = 99;
    state.contrabandHoldCount = 2;
    const roll = await generateDeterministicRoll('root', 'match-tether', 0, { eventCatalog: sectorSmugglerManifest.eventTags });
    const check = await checkFor(roll, 0.1);
    const result = resolveTacticalForceRoll(state, chart, roll, check, { type: 'evade', forcePoints: 0 });
    expect(result.tetherRisk).toBeGreaterThan(0.8);
    expect(result.overextended).toBe(true);
    expect(result.state.contrabandHoldCount).toBeLessThan(2);
  });
});

describe('sector smuggler blind ECM, warp spool, and heist stubs', () => {
  it('scores accurate ECM frequency locks above noisy locks', () => {
    const target = deriveEcmTarget('seed-ecm');
    const accurate = evaluateEcmFrequencyLock(
      {
        holdDurationMs: 1200,
        samples: Array.from({ length: 8 }, (_, i) => ({ frequency: target.frequency, phase: target.phase, timestampMs: i * 120 })),
      },
      target
    );
    const noisy = evaluateEcmFrequencyLock(
      {
        holdDurationMs: 1200,
        samples: Array.from({ length: 8 }, (_, i) => ({ frequency: target.frequency + 18, phase: target.phase + 0.8, timestampMs: i * 120 })),
      },
      target
    );
    expect(accurate.rawScore).toBeGreaterThan(noisy.rawScore);
    expect(accurate.normalizedRatio).toBeGreaterThan(0.85);
  });

  it('scores correct dynamic warp spool triage responses', () => {
    const prompts = generateWarpPrompts('seed-warp', 5);
    const events = prompts.map((prompt) => ({
      promptIndex: prompt.promptIndex,
      action: prompt.requiredAction,
      timestampMs: prompt.triggerMs + 100,
      spoolLoad: 0.62,
      heat: 0.45,
      alignment: 0.75,
    }));
    const score = evaluateWarpSpoolTriage(events, prompts);
    expect(score.rawScore).toBeGreaterThan(85);
  });

  it('banks and resolves high-stakes heist stubs idempotently', async () => {
    const vault = new StubVault(new MemoryStubAdapter());
    const roll = await generateDeterministicRoll('root', 'match-heist', 2, {
      eventCatalog: sectorSmugglerManifest.eventTags,
      eventTag: 'SYNDICATE_DROP',
    });
    const stub = await bankHighStakesHeist({ vault, matchId: 'match-heist', roll });
    const first = await resolveHeistStub({ vault, stubId: stub.stubId, contrabandHoldCount: 2, resolvedAt: new Date(0).toISOString() });
    const replay = await resolveHeistStub({ vault, stubId: stub.stubId, contrabandHoldCount: 2, resolvedAt: new Date(0).toISOString() });
    expect(replay.resolution.outcomeHash).toBe(first.resolution.outcomeHash);
    expect(first.payout.credits).toBeGreaterThan(0);
  });

  it('keeps generated node metadata within the tactical ruleset', () => {
    const chart = generateStarChart('seed-node-metadata');
    for (const node of chart.nodes) {
      expect(nodeById(chart, node.id).type).toBe(node.type);
      expect(node.risk).toBeGreaterThanOrEqual(0);
      expect(node.risk).toBeLessThanOrEqual(0.65);
    }
  });
});
