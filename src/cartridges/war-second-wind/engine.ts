import { clamp, deterministicShuffle, round2, stableJsonClone } from '../../shared/deterministic';
import { cardLabel } from './deck';
import type {
  CardStatus,
  RoundResult,
  Suit,
  WarAutoClashResult,
  WarCard,
  WarClashEvent,
  WarState,
} from './types';

export function cloneWarState(state: WarState): WarState {
  return stableJsonClone(state);
}

function isMuskCard(card: WarCard, muskRank: number | null, removedByRank: Record<number, number>): boolean {
  if (muskRank == null || card.isJoker) return false;
  if ((removedByRank[muskRank] ?? 0) >= 4) return false;
  return card.rank === muskRank;
}

function isTrumpCard(card: WarCard, trumpSuit: Suit | null): boolean {
  return trumpSuit != null && !card.isJoker && card.suit === trumpSuit;
}

function categoryOf(card: WarCard, state: WarState): number {
  if (card.isJoker) return 3;
  if (isMuskCard(card, state.muskRank, state.removedByRank)) return 2;
  if (isTrumpCard(card, state.trumpSuit)) return 1;
  return 0;
}

export function getCardStatus(card: WarCard, state: WarState): CardStatus {
  if (card.isJoker) return 'joker';
  if (isMuskCard(card, state.muskRank, state.removedByRank)) return 'musketeer';
  if (isTrumpCard(card, state.trumpSuit)) return 'trump';
  return 'normal';
}

export function compareCards(a: WarCard, b: WarCard, state: WarState): RoundResult {
  if (a.rank === b.rank) return 'tie';
  const aLevel = categoryOf(a, state);
  const bLevel = categoryOf(b, state);
  if (aLevel !== bLevel) return aLevel > bLevel ? 'p1Wins' : 'p2Wins';
  return a.rank > b.rank ? 'p1Wins' : 'p2Wins';
}

function buildReason(p1: WarCard, p2: WarCard, result: RoundResult, state: WarState): string {
  if (result === 'tie') return `Equal rank — WAR! (${cardLabel(p1)} vs ${cardLabel(p2)})`;
  const winner = result === 'p1Wins' ? p1 : p2;
  const loser = result === 'p1Wins' ? p2 : p1;
  if (winner.isJoker) return 'Joker beats all!';
  if (isMuskCard(winner, state.muskRank, state.removedByRank)) return 'Musketeer card dominates!';
  if (isTrumpCard(winner, state.trumpSuit) && !isTrumpCard(loser, state.trumpSuit)) return 'Trump suit wins!';
  return `${cardLabel(winner)} defeats ${cardLabel(loser)}`;
}

function maybeSetTrump(state: WarState): void {
  if (state.trumpSuit != null) return;
  const p1 = state.p1BattleCard;
  const p2 = state.p2BattleCard;
  if (!p1 || !p2 || p1.isJoker || p2.isJoker) return;
  if (p1.suit === p2.suit) {
    state.trumpSuit = p1.suit;
    state.statusBanner = `Trump suit declared: ${p1.suit?.toUpperCase()}!`;
  }
}

function removeCardFromGame(state: WarState, card: WarCard): void {
  state.removedCardIds.push(card.id);
  if (!card.isJoker) {
    state.removedByRank[card.rank] = (state.removedByRank[card.rank] ?? 0) + 1;
  }
}

function endGame(state: WarState, winner: 'Player 1' | 'Player 2'): void {
  state.gameWinner = winner;
  state.phase = 'gameOver';
  state.statusBanner = `${winner} wins the war.`;
}

function pauseForSecondWind(state: WarState, playerNum: 1 | 2): void {
  state.secondWindCheckpoint = {
    recipient: playerNum,
    offeredCardIds: state.secondWindDeck.map((card) => card.id),
    createdAtRound: state.round,
    reason: 'deck_exhausted',
  };
  state.phase = 'secondWindPause';
  state.statusBanner = `Player ${playerNum} reached the Second Wind discard checkpoint.`;
}

function refillIfEmpty(state: WarState, playerNum: 1 | 2): 'ok' | 'empty' | 'paused' {
  const deck = playerNum === 1 ? state.p1Deck : state.p2Deck;
  const discard = playerNum === 1 ? state.p1Discard : state.p2Discard;
  if (deck.length > 0) return 'ok';
  if (discard.length > 0) {
    deck.push(...deterministicShuffle(discard, state.reshuffleSalt, `recycle:p${playerNum}:${state.round}`));
    discard.length = 0;
    state.statusBanner = `Player ${playerNum} shuffled their discard pile into their deck.`;
    return 'ok';
  }
  if (!state.secondWindUsed && state.secondWindDeck.length > 0) {
    pauseForSecondWind(state, playerNum);
    return 'paused';
  }
  return 'empty';
}

export function applySecondWindDecision(state: WarState, discardCardIds: readonly string[] = []): WarState {
  const checkpoint = state.secondWindCheckpoint;
  if (!checkpoint || state.phase !== 'secondWindPause') {
    throw new Error('No active Second Wind checkpoint.');
  }
  const offered = new Set(checkpoint.offeredCardIds);
  const discards = new Set(discardCardIds);
  for (const id of discards) {
    if (!offered.has(id)) {
      throw new Error(`Second Wind card "${id}" was not offered at this checkpoint.`);
    }
  }

  const recipientDeck = checkpoint.recipient === 1 ? state.p1Deck : state.p2Deck;
  const kept: WarCard[] = [];
  for (const card of state.secondWindDeck) {
    if (discards.has(card.id)) {
      removeCardFromGame(state, card);
    } else {
      kept.push(card);
    }
  }
  recipientDeck.push(...kept);
  state.secondWindDeck = [];
  state.secondWindUsed = true;
  state.secondWindRecipient = checkpoint.recipient === 1 ? 'Player 1' : 'Player 2';
  state.statusBanner = `${state.secondWindRecipient} accepted ${kept.length} Second Wind cards and burned ${discards.size}.`;
  state.secondWindCheckpoint = null;
  state.phase = 'idle';
  return state;
}

export function playRound(state: WarState): WarState {
  const p1Status = refillIfEmpty(state, 1);
  if (p1Status === 'paused') return state;
  const p2Status = refillIfEmpty(state, 2);
  if (p2Status === 'paused') return state;
  if (p1Status === 'empty' || p2Status === 'empty') {
    endGame(state, p2Status === 'empty' ? 'Player 1' : 'Player 2');
    return state;
  }

  state.p1BattleCard = state.p1Deck.shift() ?? null;
  state.p2BattleCard = state.p2Deck.shift() ?? null;
  if (!state.p1BattleCard || !state.p2BattleCard) {
    endGame(state, state.p1BattleCard ? 'Player 1' : 'Player 2');
    return state;
  }

  state.round += 1;
  state.roundReason = null;
  state.warDepth = 0;
  maybeSetTrump(state);
  state.lastResult = compareCards(state.p1BattleCard, state.p2BattleCard, state);
  state.roundReason = buildReason(state.p1BattleCard, state.p2BattleCard, state.lastResult, state);
  if (state.lastResult !== 'tie') {
    state.pot.push(state.p1BattleCard, state.p2BattleCard);
  }
  state.phase = 'result';
  return state;
}

export function startWar(state: WarState): WarState {
  state.warDepth += 1;
  state.warsTriggered += 1;
  state.maxWarChainDepth = Math.max(state.maxWarChainDepth, state.warDepth);

  if (state.p1BattleCard) removeCardFromGame(state, state.p1BattleCard);
  if (state.p2BattleCard) removeCardFromGame(state, state.p2BattleCard);
  if (state.muskRank == null && state.p1BattleCard && !state.p1BattleCard.isJoker) {
    state.muskRank = state.p1BattleCard.rank;
    state.statusBanner = `${state.p1BattleCard.rank}s are now Musketeers!`;
  }

  const p1Total = state.p1Deck.length + state.p1Discard.length;
  const p2Total = state.p2Deck.length + state.p2Discard.length;
  const p1Take = clamp(p1Total - 1, 0, 3);
  const p2Take = clamp(p2Total - 1, 0, 3);
  state.p1FaceDownCount = p1Take;
  state.p2FaceDownCount = p2Take;

  for (let i = 0; i < p1Take; i++) {
    if (refillIfEmpty(state, 1) !== 'ok') break;
    const card = state.p1Deck.shift();
    if (card) state.pot.push(card);
  }
  for (let i = 0; i < p2Take; i++) {
    if (refillIfEmpty(state, 2) !== 'ok') break;
    const card = state.p2Deck.shift();
    if (card) state.pot.push(card);
  }

  state.p1BattleCard = null;
  state.p2BattleCard = null;
  if (state.phase !== 'secondWindPause') {
    state.phase = 'warPending';
  }
  return state;
}

export function flipWarCard(state: WarState): WarState {
  const p1Status = refillIfEmpty(state, 1);
  if (p1Status === 'paused') return state;
  const p2Status = refillIfEmpty(state, 2);
  if (p2Status === 'paused') return state;
  if (p1Status === 'empty' || p2Status === 'empty') {
    endGame(state, p1Status === 'empty' ? 'Player 2' : 'Player 1');
    return state;
  }

  state.p1BattleCard = state.p1Deck.shift() ?? null;
  state.p2BattleCard = state.p2Deck.shift() ?? null;
  if (!state.p1BattleCard || !state.p2BattleCard) {
    endGame(state, state.p1BattleCard ? 'Player 1' : 'Player 2');
    return state;
  }

  state.roundReason = null;
  maybeSetTrump(state);
  state.lastResult = compareCards(state.p1BattleCard, state.p2BattleCard, state);
  state.roundReason = buildReason(state.p1BattleCard, state.p2BattleCard, state.lastResult, state);
  if (state.lastResult !== 'tie') {
    state.pot.push(state.p1BattleCard, state.p2BattleCard);
  }
  state.phase = 'warResult';
  return state;
}

export function awardPot(state: WarState): WarState {
  if (!state.lastResult || state.lastResult === 'tie') {
    throw new Error('Cannot award pot before a decisive clash.');
  }
  const isP1Win = state.lastResult === 'p1Wins';
  const winnerDiscard = isP1Win ? state.p1Discard : state.p2Discard;
  const loserNum = isP1Win ? 2 : 1;
  const wasWar = state.warDepth > 0;

  if (isP1Win) {
    state.p1WinStreak += 1;
    state.p2WinStreak = 0;
    state.p1RoundsWon += 1;
  } else {
    state.p2WinStreak += 1;
    state.p1WinStreak = 0;
    state.p2RoundsWon += 1;
  }
  if (wasWar) {
    if (isP1Win) state.p1WarsWon += 1;
    else state.p2WarsWon += 1;
  }

  const winnerCard = isP1Win ? state.p1BattleCard : state.p2BattleCard;
  const wonByTrump = winnerCard != null && getCardStatus(winnerCard, state) === 'trump';
  if (isP1Win) {
    state.p1TrumpStreak = wonByTrump ? state.p1TrumpStreak + 1 : 0;
    state.p2TrumpStreak = 0;
    state.p1MaxTrumpStreak = Math.max(state.p1MaxTrumpStreak, state.p1TrumpStreak);
  } else {
    state.p2TrumpStreak = wonByTrump ? state.p2TrumpStreak + 1 : 0;
    state.p1TrumpStreak = 0;
    state.p2MaxTrumpStreak = Math.max(state.p2MaxTrumpStreak, state.p2TrumpStreak);
  }

  if (state.p1BattleCard && state.p2BattleCard) {
    const loserCard = isP1Win ? state.p2BattleCard : state.p1BattleCard;
    const loserIndex = state.pot.findIndex((card) => card.id === loserCard.id);
    if (loserIndex >= 0) {
      const [card] = state.pot.splice(loserIndex, 1);
      state.pot.push(card);
    }
  }

  const trick = [...state.pot];
  if (isP1Win) state.p1LastTrick = trick;
  else state.p2LastTrick = trick;
  winnerDiscard.push(...state.pot);
  state.pot = [];
  state.roundReason = null;
  state.warDepth = 0;
  state.p1BattleCard = null;
  state.p2BattleCard = null;
  state.lastResult = null;
  state.p1FaceDownCount = 0;
  state.p2FaceDownCount = 0;

  const p1Total = state.p1Deck.length + state.p1Discard.length;
  const p2Total = state.p2Deck.length + state.p2Discard.length;
  state.p1MaxCardsHeld = Math.max(state.p1MaxCardsHeld, p1Total);
  state.p2MaxCardsHeld = Math.max(state.p2MaxCardsHeld, p2Total);
  if (p1Total <= 5) state.p1WasLowCards = true;
  if (p2Total <= 5) state.p2WasLowCards = true;
  if (p1Total <= 1) state.p1WasOneCard = true;
  if (p2Total <= 1) state.p2WasOneCard = true;

  const loserDeck = isP1Win ? state.p2Deck : state.p1Deck;
  const loserDiscard = isP1Win ? state.p2Discard : state.p1Discard;
  if (loserDeck.length === 0 && loserDiscard.length === 0) {
    if (!state.secondWindUsed && state.secondWindDeck.length > 0) {
      pauseForSecondWind(state, loserNum as 1 | 2);
      return state;
    }
    endGame(state, isP1Win ? 'Player 1' : 'Player 2');
    return state;
  }

  state.phase = 'idle';
  return state;
}

function totalCards(state: WarState, player: 1 | 2): number {
  return player === 1
    ? state.p1Deck.length + state.p1Discard.length
    : state.p2Deck.length + state.p2Discard.length;
}

function strengthOf(cards: readonly WarCard[], state: WarState): number {
  return cards.reduce((sum, card) => sum + card.rank + categoryOf(card, state) * 4, 0);
}

export function computeWarWinProbability(state: WarState): number {
  const p1Cards = [...state.p1Deck, ...state.p1Discard];
  const p2Cards = [...state.p2Deck, ...state.p2Discard];
  const countDelta = p1Cards.length - p2Cards.length;
  const strengthDelta = strengthOf(p1Cards, state) - strengthOf(p2Cards, state);
  const logistic = 1 / (1 + Math.exp(-(countDelta * 0.11 + strengthDelta * 0.012)));
  return round2(clamp(logistic, 0.01, 0.99));
}

export interface AutoClashOptions {
  maxSteps?: number;
  chooseSecondWindDiscards?: (offeredCardIds: readonly string[], state: WarState) => readonly string[];
}

function snapshotEvent(
  state: WarState,
  index: number,
  type: WarClashEvent['type'],
  winner: 'Player 1' | 'Player 2' | null,
  result: RoundResult | null,
  description: string
): WarClashEvent {
  return {
    index,
    round: state.round,
    type,
    winner,
    result,
    potSize: state.pot.length,
    p1Cards: totalCards(state, 1),
    p2Cards: totalCards(state, 2),
    winProbability: computeWarWinProbability(state),
    description,
  };
}

export function runAutoClash(initialState: WarState, options: AutoClashOptions = {}): WarAutoClashResult {
  const state = cloneWarState(initialState);
  const maxSteps = Math.max(1, Math.floor(options.maxSteps ?? 2000));
  const events: WarClashEvent[] = [];
  const checkpoints: WarAutoClashResult['checkpoints'] = [];
  let completed = false;

  for (let step = 0; step < maxSteps; step++) {
    if (state.phase === 'gameOver') {
      completed = true;
      events.push(snapshotEvent(state, events.length, 'game-over', state.gameWinner, null, state.statusBanner ?? 'Game over.'));
      break;
    }

    if (state.phase === 'secondWindPause') {
      const checkpoint = stableJsonClone(state.secondWindCheckpoint!);
      checkpoints.push(checkpoint);
      events.push(snapshotEvent(state, events.length, 'second-wind', null, null, state.statusBanner ?? 'Second Wind checkpoint.'));
      const discards = options.chooseSecondWindDiscards?.(checkpoint.offeredCardIds, cloneWarState(state)) ?? [];
      applySecondWindDecision(state, discards);
      continue;
    }

    if (state.phase === 'idle') {
      playRound(state);
      continue;
    }

    if (state.phase === 'result' || state.phase === 'warResult') {
      if (state.lastResult === 'tie') {
        startWar(state);
        if ((state.phase as WarState['phase']) === 'warPending') {
          events.push(snapshotEvent(state, events.length, 'war', null, 'tie', 'Always-War tie burned both battle cards.'));
        }
        continue;
      }
      const decisiveWinner = state.lastResult === 'p1Wins' ? 'Player 1' : 'Player 2';
      const wasWar = state.warDepth > 0;
      const reason = state.roundReason ?? 'Clash resolved.';
      awardPot(state);
      events.push(snapshotEvent(state, events.length, wasWar ? 'war-result' : 'round', decisiveWinner, null, reason));
      continue;
    }

    if (state.phase === 'warPending') {
      flipWarCard(state);
      continue;
    }
  }

  return { state, events, checkpoints, completed };
}
