import { hashToUnitFloat, sha256HexSync } from '@digitalcanopy/reels-engine';

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function hashFloat(seed: string, salt: string, wordOffset = 0): number {
  return hashToUnitFloat(sha256HexSync(`${seed}:${salt}`), wordOffset);
}

export function hashInt(seed: string, salt: string, minInclusive: number, maxInclusive: number): number {
  const min = Math.ceil(minInclusive);
  const max = Math.floor(maxInclusive);
  if (max <= min) return min;
  return min + Math.floor(hashFloat(seed, salt) * (max - min + 1));
}

export function deterministicShuffle<T>(items: readonly T[], seed: string, salt = 'shuffle'): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(hashFloat(seed, `${salt}:${i}`) * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function stableJsonClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
