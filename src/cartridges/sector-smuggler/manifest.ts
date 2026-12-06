import type { CartridgePluginAdapter, CartridgePluginManifest, DramaSignalInput } from '@digitalcanopy/dramacast';
import { validateCartridgeManifest } from '@digitalcanopy/dramacast/cartridge';
import rawManifest from './sector-smuggler.cartridge.json';
import { computeSmugglerWinProbability } from './tactics';
import type { SmugglerState, StarChart } from './types';

export const sectorSmugglerManifest: CartridgePluginManifest = validateCartridgeManifest(
  rawManifest as CartridgePluginManifest
);

export interface SectorSmugglerSnapshot {
  chart: StarChart;
  state: SmugglerState;
}

export const sectorSmugglerAdapter: CartridgePluginAdapter<SectorSmugglerSnapshot> = {
  manifest: sectorSmugglerManifest,
  serializeStateSnapshot(snapshot) {
    return JSON.parse(JSON.stringify(snapshot)) as Record<string, unknown>;
  },
  deserializeStateSnapshot(snapshot) {
    return JSON.parse(JSON.stringify(snapshot)) as SectorSmugglerSnapshot;
  },
  computeWinProbability(snapshot) {
    return computeSmugglerWinProbability(snapshot.state, snapshot.chart);
  },
  extractDramaSignals(prevState, nextState): Partial<DramaSignalInput> {
    const tetherSwing = nextState.state.logisticsTether - (prevState?.state.logisticsTether ?? nextState.state.logisticsTether);
    return {
      hullIntegrity: nextState.state.hullIntegrity,
      isHighStakes: nextState.state.contrabandHoldCount >= 3 || nextState.state.logisticsTether >= 75,
      customTensionBoost:
        (nextState.state.renegadePivotUsed && !prevState?.state.renegadePivotUsed ? 12 : 0) +
        (tetherSwing >= 20 ? 7 : 0) +
        (nextState.state.hullIntegrity <= 5 ? 8 : 0),
      eventTag: nextState.state.renegadePivotUsed && !prevState?.state.renegadePivotUsed ? 'RENEGADE_PIVOT' : undefined,
    };
  },
};
