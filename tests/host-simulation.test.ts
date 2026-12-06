import { describe, expect, it } from 'vitest';
import { simulateSectorSmugglerCartridge, simulateWarSecondWindCartridge } from '../src/host/simulation';

const base = { rootSeed: 'host-verify-seed', matchId: 'host-verify-match', playerId: 'Tymz', rollCount: 8 };

describe('cartridge host simulation', () => {
  it('creates deterministic War steps, cabinet rewards, and a director timeline', async () => {
    const first = await simulateWarSecondWindCartridge(base);
    const second = await simulateWarSecondWindCartridge(base);
    expect(first.steps).toEqual(second.steps);
    const stripTimestamp = ({ grantedAt: _grantedAt, ...grant }: typeof first.cabinetGrant) => grant;
    expect(stripTimestamp(first.cabinetGrant)).toEqual(stripTimestamp(second.cabinetGrant));
    expect(first.timeline.keyframes.length).toBeGreaterThan(0);
    expect(first.breakdowns.length).toBe(first.steps.length);
  }, 20000);

  it('creates deterministic Smuggler tactical steps and bankable heist payouts', async () => {
    const first = await simulateSectorSmugglerCartridge(base);
    const second = await simulateSectorSmugglerCartridge(base);
    expect(first.steps).toEqual(second.steps);
    expect(first.artifact.heistPayouts).toEqual(second.artifact.heistPayouts);
    expect(first.timeline.keyframes.length).toBeGreaterThan(0);
    expect(first.artifact.chart.nodeCount).toBeGreaterThanOrEqual(7);
  }, 20000);
});
