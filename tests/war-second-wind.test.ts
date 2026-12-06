import { describe, expect, it } from 'vitest';
import { validateCartridgeManifest } from '@digitalcanopy/dramacast';
import {
  applySecondWindDecision,
  buildFullDeck,
  compareCards,
  createInitialWarState,
  playRound,
  prepareBlindShuffleRoll,
  runAutoClash,
  scoreShufflePerformance,
  shuffleWarDeck,
  warSecondWindManifest,
  type ShufflePerformance,
} from '../src/cartridges/war-second-wind';

const performance: ShufflePerformance = {
  minigameId: 'blind-overhand-shuffle',
  timestampsMs: [0, 145, 292, 438, 581, 728, 874, 1020, 1166, 1312],
};

describe('war-second-wind cartridge manifest and blind shuffle minigames', () => {
  it('validates the authored cartridge ruleset and drama heuristic config', () => {
    expect(() => validateCartridgeManifest(warSecondWindManifest)).not.toThrow();
    expect(warSecondWindManifest.metadata?.ruleset).toMatchObject({
      deckCards: 54,
      alwaysWar: true,
      secondWindDiscardCheckpoint: true,
    });
    expect(warSecondWindManifest.dramaWeights?.comebackSwingWeight).toBeGreaterThan(1);
  });

  it('scores rhythm minigames and derives a deterministic blind shuffle', async () => {
    const score = scoreShufflePerformance(performance);
    expect(score.rawScore).toBeGreaterThan(70);
    const first = await prepareBlindShuffleRoll('seed-a', 'match-a', performance, warSecondWindManifest.eventTags);
    const second = await prepareBlindShuffleRoll('seed-a', 'match-a', performance, warSecondWindManifest.eventTags);
    expect(first.check.selectedSubSeed).toBe(second.check.selectedSubSeed);
    expect(shuffleWarDeck(first.check.selectedSubSeed, performance.minigameId)).toEqual(
      shuffleWarDeck(second.check.selectedSubSeed, performance.minigameId)
    );
  });

  it('supports overhand, bridge, and CCG star-pattern scoring paths', () => {
    const bridge = scoreShufflePerformance({ minigameId: 'blind-bridge-shuffle', timestampsMs: [0, 92, 184, 276, 368, 460, 552, 644] });
    const star = scoreShufflePerformance({
      minigameId: 'ccg-star-pattern-rhythm',
      timestampsMs: [0, 260, 520, 780, 1040],
      points: [
        { x: 0.5, y: 0.12, timestampMs: 0 },
        { x: 0.86, y: 0.38, timestampMs: 260 },
        { x: 0.72, y: 0.82, timestampMs: 520 },
        { x: 0.28, y: 0.82, timestampMs: 780 },
        { x: 0.14, y: 0.38, timestampMs: 1040 },
      ],
    });
    expect(bridge.rawScore).toBeGreaterThan(70);
    expect(star.rawScore).toBeGreaterThan(70);
  });
});

describe('war-second-wind deterministic auto-clash engine', () => {
  it('implements always-war ties even when categories differ', () => {
    const state = createInitialWarState(buildFullDeck());
    const a = { id: 'joker-test', rank: 14, suit: null, isJoker: true };
    const b = { id: 'hearts-14-test', rank: 14, suit: 'hearts' as const, isJoker: false };
    expect(compareCards(a, b, state)).toBe('tie');
  });

  it('pauses at Second Wind and applies validated discard decisions', () => {
    const state = createInitialWarState(buildFullDeck());
    state.p1Deck = [];
    state.p1Discard = [];
    playRound(state);
    expect(state.phase).toBe('secondWindPause');
    expect(state.secondWindCheckpoint?.recipient).toBe(1);
    const offered = state.secondWindCheckpoint?.offeredCardIds ?? [];
    applySecondWindDecision(state, offered.slice(0, 2));
    expect(state.phase).toBe('idle');
    expect(state.p1Deck).toHaveLength(16);
    expect(state.removedCardIds).toHaveLength(2);
    expect(state.secondWindUsed).toBe(true);
  });

  it('reproduces identical auto-clash event ledgers from the same shuffled seed', async () => {
    const blind = await prepareBlindShuffleRoll('seed-deterministic', 'match-deterministic', performance, warSecondWindManifest.eventTags);
    const deck = shuffleWarDeck(blind.check.selectedSubSeed, performance.minigameId);
    const first = runAutoClash(createInitialWarState(deck, blind.check.selectedSubSeed), { maxSteps: 800 });
    const second = runAutoClash(createInitialWarState(deck, blind.check.selectedSubSeed), { maxSteps: 800 });
    expect(first.events).toEqual(second.events);
    expect(first.state).toEqual(second.state);
    expect(first.events.length).toBeGreaterThan(0);
    expect(first.state.maxWarChainDepth).toBeGreaterThanOrEqual(0);
  });
});
