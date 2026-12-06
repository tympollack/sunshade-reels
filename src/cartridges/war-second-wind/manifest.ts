import type { CartridgePluginAdapter, CartridgePluginManifest, DramaSignalInput } from '@digitalcanopy/dramacast';
import { validateCartridgeManifest } from '@digitalcanopy/dramacast/cartridge';
import rawManifest from './war-second-wind.cartridge.json';
import { computeWarWinProbability } from './engine';
import type { WarState } from './types';

export const warSecondWindManifest: CartridgePluginManifest = validateCartridgeManifest(
  rawManifest as CartridgePluginManifest
);

export const warSecondWindAdapter: CartridgePluginAdapter<WarState> = {
  manifest: warSecondWindManifest,
  serializeStateSnapshot(state) {
    return JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
  },
  deserializeStateSnapshot(snapshot) {
    return JSON.parse(JSON.stringify(snapshot)) as WarState;
  },
  computeWinProbability(state) {
    return computeWarWinProbability(state);
  },
  extractDramaSignals(prevState, nextState, step): Partial<DramaSignalInput> {
    const warChainBoost = Math.min(15, Math.max(0, nextState.maxWarChainDepth - (prevState?.maxWarChainDepth ?? 0)) * 5);
    const lowCards = Math.min(
      nextState.p1Deck.length + nextState.p1Discard.length,
      nextState.p2Deck.length + nextState.p2Discard.length
    );
    return {
      customTensionBoost: warChainBoost + (lowCards <= 5 ? 6 : 0),
      isHighStakes: nextState.phase === 'secondWindPause' || nextState.warDepth > 0,
      eventTag: nextState.phase === 'secondWindPause' ? 'SECOND_WIND_CHECKPOINT' : undefined,
      scoreDelta: step.score,
    };
  },
};
