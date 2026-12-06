import { deterministicShuffle } from '../../shared/deterministic';
import type { Suit, WarCard, WarState } from './types';

export const SUITS: readonly Suit[] = ['hearts', 'diamonds', 'clubs', 'spades'];

export function rankLabel(rank: number): string {
  if (rank === 1) return 'A';
  if (rank === 11) return 'J';
  if (rank === 12) return 'Q';
  if (rank === 13) return 'K';
  return String(rank);
}

export function cardLabel(card: WarCard): string {
  if (card.isJoker) return 'Joker';
  const suitSymbols: Record<Suit, string> = {
    hearts: '♥',
    diamonds: '♦',
    clubs: '♣',
    spades: '♠',
  };
  return `${rankLabel(card.rank)}${card.suit ? suitSymbols[card.suit] : ''}`;
}

export function buildFullDeck(): WarCard[] {
  const cards: WarCard[] = [];
  for (const suit of SUITS) {
    for (let rank = 1; rank <= 13; rank++) {
      cards.push({ id: `${suit}-${rank}`, rank, suit, isJoker: false });
    }
  }
  cards.push({ id: 'joker-1', rank: 14, suit: null, isJoker: true });
  cards.push({ id: 'joker-2', rank: 14, suit: null, isJoker: true });
  return cards;
}

export function createInitialWarState(shuffledDeck?: readonly WarCard[], reshuffleSalt = 'war-second-wind'): WarState {
  const allCards = [...(shuffledDeck ?? buildFullDeck())];
  if (allCards.length !== 54) {
    throw new Error(`War: Second Wind requires a 54-card deck; received ${allCards.length}.`);
  }
  return {
    p1Deck: allCards.slice(0, 18),
    p2Deck: allCards.slice(18, 36),
    secondWindDeck: allCards.slice(36, 54),
    p1Discard: [],
    p2Discard: [],
    pot: [],
    p1BattleCard: null,
    p2BattleCard: null,
    p1LastTrick: [],
    p2LastTrick: [],
    removedCardIds: [],
    removedByRank: {},
    round: 0,
    warDepth: 0,
    maxWarChainDepth: 0,
    warsTriggered: 0,
    trumpSuit: null,
    muskRank: null,
    secondWindUsed: false,
    secondWindRecipient: null,
    secondWindCheckpoint: null,
    phase: 'idle',
    gameWinner: null,
    lastResult: null,
    roundReason: null,
    statusBanner: null,
    p1FaceDownCount: 0,
    p2FaceDownCount: 0,
    p1WinStreak: 0,
    p2WinStreak: 0,
    p1RoundsWon: 0,
    p2RoundsWon: 0,
    p1WarsWon: 0,
    p2WarsWon: 0,
    p1TrumpStreak: 0,
    p2TrumpStreak: 0,
    p1MaxTrumpStreak: 0,
    p2MaxTrumpStreak: 0,
    p1MaxCardsHeld: 18,
    p2MaxCardsHeld: 18,
    p1WasLowCards: false,
    p2WasLowCards: false,
    p1WasOneCard: false,
    p2WasOneCard: false,
    reshuffleSalt,
  };
}

export function shuffleWarDeck(seed: string, minigameId: string): WarCard[] {
  return deterministicShuffle(buildFullDeck(), seed, `wsw:${minigameId}:deck`);
}
