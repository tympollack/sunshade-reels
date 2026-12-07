export type Suit = 'hearts' | 'diamonds' | 'clubs' | 'spades';

export interface WarCard {
  id: string;
  rank: number;
  suit: Suit | null;
  isJoker: boolean;
}

export type RoundResult = 'p1Wins' | 'p2Wins' | 'tie';
export type CardStatus = 'normal' | 'trump' | 'musketeer' | 'joker';
export type WarPhase =
  | 'idle'
  | 'result'
  | 'warPending'
  | 'warResult'
  | 'secondWindPause'
  | 'gameOver';

export interface SecondWindCheckpoint {
  recipient: 1 | 2;
  offeredCardIds: string[];
  createdAtRound: number;
  reason: 'deck_exhausted';
}

export interface WarState {
  p1Deck: WarCard[];
  p2Deck: WarCard[];
  secondWindDeck: WarCard[];
  p1Discard: WarCard[];
  p2Discard: WarCard[];
  pot: WarCard[];
  p1BattleCard: WarCard | null;
  p2BattleCard: WarCard | null;
  p1LastTrick: WarCard[];
  p2LastTrick: WarCard[];
  removedCardIds: string[];
  removedByRank: Record<number, number>;
  round: number;
  warDepth: number;
  maxWarChainDepth: number;
  warsTriggered: number;
  trumpSuit: Suit | null;
  muskRank: number | null;
  secondWindUsed: boolean;
  secondWindRecipient: 'Player 1' | 'Player 2' | null;
  secondWindCheckpoint: SecondWindCheckpoint | null;
  phase: WarPhase;
  gameWinner: 'Player 1' | 'Player 2' | null;
  lastResult: RoundResult | null;
  roundReason: string | null;
  statusBanner: string | null;
  p1FaceDownCount: number;
  p2FaceDownCount: number;
  p1WinStreak: number;
  p2WinStreak: number;
  p1RoundsWon: number;
  p2RoundsWon: number;
  p1WarsWon: number;
  p2WarsWon: number;
  p1TrumpStreak: number;
  p2TrumpStreak: number;
  p1MaxTrumpStreak: number;
  p2MaxTrumpStreak: number;
  p1MaxCardsHeld: number;
  p2MaxCardsHeld: number;
  p1WasLowCards: boolean;
  p2WasLowCards: boolean;
  p1WasOneCard: boolean;
  p2WasOneCard: boolean;
  reshuffleSalt: string;
}

export interface WarClashEvent {
  index: number;
  round: number;
  type: 'round' | 'war' | 'war-result' | 'second-wind' | 'game-over';
  winner: 'Player 1' | 'Player 2' | null;
  result: RoundResult | null;
  potSize: number;
  p1Cards: number;
  p2Cards: number;
  winProbability: number;
  description: string;
}

export interface WarAutoClashResult {
  state: WarState;
  events: WarClashEvent[];
  checkpoints: SecondWindCheckpoint[];
  completed: boolean;
}
