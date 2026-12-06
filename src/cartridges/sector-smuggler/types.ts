import type { SubSeedTier } from '@digitalcanopy/reels-engine';

export type StarNodeType = 'start' | 'customs' | 'salvage' | 'syndicate' | 'nebula' | 'heist' | 'extraction';

export interface StarNode {
  id: string;
  index: number;
  layer: number;
  type: StarNodeType;
  x: number;
  y: number;
  risk: number;
  reward: number;
  tetherCost: number;
}

export interface StarEdge {
  from: string;
  to: string;
  risk: number;
}

export interface StarChart {
  seed: string;
  nodeCount: number;
  nodes: StarNode[];
  edges: StarEdge[];
  startNodeId: string;
  extractionNodeId: string;
}

export type SmugglerActionType = 'escort' | 'evade' | 'overload' | 'renegade-pivot';

export interface TacticalAction {
  type: SmugglerActionType;
  forcePoints: number;
}

export interface SmugglerState {
  nodeId: string;
  hullIntegrity: number;
  maxHullIntegrity: number;
  tacticalForce: number;
  logisticsTether: number;
  heat: number;
  contrabandHoldCount: number;
  score: number;
  visitedNodeIds: string[];
  renegadePivotUsed: boolean;
  status: 'running' | 'extracted' | 'destroyed';
  log: string[];
}

export interface TacticalResolution {
  state: SmugglerState;
  success: boolean;
  advancedToNodeId: string | null;
  outcomeRoll: number;
  successChance: number;
  tierModifier: number;
  tetherRisk: number;
  overextended: boolean;
  renegadePivotTriggered: boolean;
  scoreDelta: number;
  winProbability: number;
  eventTag: string;
  logEntry: string;
}

export interface EcmSample {
  frequency: number;
  phase: number;
  timestampMs: number;
}

export interface EcmFrequencyLockInput {
  samples: EcmSample[];
  holdDurationMs: number;
}

export interface EcmTarget {
  frequency: number;
  phase: number;
  toleranceFrequency: number;
  tolerancePhase: number;
}

export type WarpTriageActionType = 'throttle' | 'cool' | 'align';

export interface WarpTriageInputEvent {
  promptIndex: number;
  action: WarpTriageActionType;
  timestampMs: number;
  spoolLoad: number;
  heat: number;
  alignment: number;
}

export interface WarpPrompt {
  promptIndex: number;
  requiredAction: WarpTriageActionType;
  triggerMs: number;
  deadlineMs: number;
}

export interface MinigameEvaluation {
  minigameId: string;
  rawScore: number;
  maxScore: number;
  normalizedRatio: number;
  breakdown: Record<string, number>;
}

export interface HeistPayout {
  credits: number;
  heatDelta: number;
  contrabandDelta: number;
  tier: SubSeedTier;
  outcomeHash: string;
}
