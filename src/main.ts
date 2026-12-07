import './styles.css';
import type { DramaScoreBreakdown } from '@digitalcanopy/dramacast';
import type { CabinetRewardGrant } from './shared/cabinet';
import {
  buildDartUpCosmeticDropPayload,
  buildHubProfileTitlePayload,
  createBrowserCabinetBridge,
} from './shared/cabinet';
import type { ShuffleMinigameId, ShufflePerformance } from './cartridges/war-second-wind';
import { scoreShufflePerformance } from './cartridges/war-second-wind';
import { WebGlVectorReelRenderer, buildStarChartVectorScene } from './cartridges/sector-smuggler';
import {
  simulateSectorSmugglerCartridge,
  simulateWarSecondWindCartridge,
  type CartridgeSimulationResult,
  type SmugglerSimulationArtifact,
  type WarSimulationArtifact,
} from './host/simulation';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Missing #app root.');

type CartridgeChoice = 'war-second-wind' | 'dart-up-sector-smuggler';

let selectedCartridge: CartridgeChoice = 'war-second-wind';
let selectedShuffle: ShuffleMinigameId = 'blind-overhand-shuffle';
let tapStartedAt = 0;
let tapTimes: number[] = [];
let tapPoints: Array<{ x: number; y: number; timestampMs: number }> = [];
const cabinetBridge = createBrowserCabinetBridge();

app.innerHTML = `
  <section class="hero">
    <div>
      <p class="eyebrow">SunShade Reels</p>
      <h1>Deterministic game cartridges</h1>
      <p class="lede">War: Second Wind and Dart Up!: Sector Smuggler running on commit-reveal rolls, blind skill checks, DramaCast scoring, cabinet unlocks, and bankable heist stubs.</p>
    </div>
    <div class="cartridge-switch" role="group" aria-label="Cartridge">
      <button data-cartridge="war-second-wind" class="active">War: Second Wind</button>
      <button data-cartridge="dart-up-sector-smuggler">Sector Smuggler</button>
    </div>
  </section>

  <section class="panel config-panel">
    <label>Root seed <input id="root-seed" value="sunshade-demo-seed" /></label>
    <label>Match ID <input id="match-id" value="demo-match-001" /></label>
    <label>Player <input id="player-id" value="Tymz" /></label>
    <label>Rolls <input id="roll-count" type="number" min="3" max="30" value="15" /></label>
  </section>

  <section class="panel" id="shuffle-panel">
    <div class="panel-heading">
      <div>
        <p class="eyebrow">Blind shuffle minigames</p>
        <h2>Tap a rhythm, then run the cartridge</h2>
      </div>
      <div class="shuffle-buttons">
        <button data-shuffle="blind-overhand-shuffle" class="active">Overhand</button>
        <button data-shuffle="blind-bridge-shuffle">Bridge</button>
        <button data-shuffle="ccg-star-pattern-rhythm">CCG star</button>
      </div>
    </div>
    <div id="tap-pad" class="tap-pad" role="button" tabindex="0">
      <span>Click/tap here 8–10 times. Star pattern uses the positions of your first five taps.</span>
      <strong id="tap-count">0 taps</strong>
    </div>
    <div class="row gap">
      <button id="clear-taps" class="secondary">Clear rhythm</button>
      <output id="shuffle-score">No shuffle performance scored yet.</output>
    </div>
  </section>

  <section class="panel run-panel">
    <button id="run-cartridge" class="run-button">Run deterministic cartridge</button>
    <p id="run-status">Ready.</p>
  </section>

  <section id="results" class="results hidden">
    <div class="grid two">
      <article class="panel" id="state-panel"></article>
      <article class="panel" id="rewards-panel"></article>
    </div>
    <article class="panel" id="visual-panel"></article>
    <article class="panel" id="timeline-panel"></article>
    <article class="panel" id="events-panel"></article>
  </section>
`;

function escapeHtml(value: unknown): string {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function currentPerformance(): ShufflePerformance {
  const timestampsMs = tapTimes.length > 0 ? [...tapTimes] : [0, 145, 290, 435, 580, 725, 870, 1015, 1160];
  return {
    minigameId: selectedShuffle,
    timestampsMs,
    points: tapPoints.length > 0 ? [...tapPoints] : undefined,
  };
}

function renderBreakdowns(breakdowns: readonly DramaScoreBreakdown[]): string {
  return breakdowns
    .slice(0, 12)
    .map(
      (frame) => `
        <tr>
          <td>${frame.rollIndex}</td>
          <td>${escapeHtml(frame.beatType)}</td>
          <td>${frame.dramaIndex.toFixed(2)}</td>
          <td>${escapeHtml(frame.cameraCue)}</td>
        </tr>`
    )
    .join('');
}

function renderRewards(grant: CabinetRewardGrant): string {
  const titles = grant.titles.length ? grant.titles.map((title) => `<span class="chip">${escapeHtml(title)}</span>`).join('') : '<span class="muted">No titles granted</span>';
  const cosmetics = grant.cosmetics
    .map((item) => `<li><strong>${escapeHtml(item.displayName)}</strong><span>${escapeHtml(item.kind)} - ${escapeHtml(item.scope)}</span></li>`)
    .join('');
  const hubPayload = buildHubProfileTitlePayload(grant);
  const dartPayload = buildDartUpCosmeticDropPayload(grant);
  const achievementCodes = hubPayload.titles
    .map((title) => `<span class="chip"><code>${escapeHtml(title.achievementCode)}</code></span>`)
    .join('');
  const dartUnlocks = dartPayload.unlocks.length
    ? dartPayload.unlocks
        .map((item) => `<li><strong>${escapeHtml(item.assetId)}</strong><span>${escapeHtml(item.assetCategory)} - ownership grant</span></li>`)
        .join('')
    : '<li><span class="muted">No Dart Up cross-game cosmetics in this chapter</span></li>';
  return `
    <p class="eyebrow">Cabinet bridge</p>
    <h2>Unlocks & profile titles</h2>
    <div class="chips">${titles}</div>
    <ul class="reward-list">${cosmetics}</ul>
    <h3>Prepared Hub title payload</h3>
    <div class="chips">${achievementCodes || '<span class="muted">No Hub titles</span>'}</div>
    <h3>Dart Up ownership payload</h3>
    <ul class="reward-list">${dartUnlocks}</ul>
  `;
}

function renderTimeline(result: CartridgeSimulationResult<unknown>): string {
  const rows = renderBreakdowns(result.breakdowns);
  return `
    <p class="eyebrow">DramaCast director</p>
    <h2>${result.timeline.targetDurationMs / 1000}s highlight timeline</h2>
    <div class="stats-inline">
      <span>Peak drama <strong>${result.timeline.peakDramaIndex.toFixed(2)}</strong></span>
      <span>Peak roll <strong>${result.timeline.peakRollIndex}</strong></span>
      <span>Keyframes <strong>${result.timeline.keyframes.length}</strong></span>
    </div>
    <table><thead><tr><th>Roll</th><th>Beat</th><th>Drama</th><th>Camera</th></tr></thead><tbody>${rows}</tbody></table>
  `;
}

function renderWar(result: CartridgeSimulationResult<WarSimulationArtifact>): void {
  const state = result.artifact.clash.state;
  document.querySelector('#state-panel')!.innerHTML = `
    <p class="eyebrow">War cartridge state</p>
    <h2>${escapeHtml(state.phase)}${state.gameWinner ? ` · ${escapeHtml(state.gameWinner)}` : ''}</h2>
    <div class="stats-grid">
      <span>Shuffle score <strong>${result.artifact.shuffleScore.toFixed(1)}</strong></span>
      <span>Shuffle tier <strong>${escapeHtml(result.artifact.shuffleTier)}</strong></span>
      <span>Rounds <strong>${state.round}</strong></span>
      <span>Wars <strong>${state.warsTriggered}</strong></span>
      <span>Max chain <strong>${state.maxWarChainDepth}</strong></span>
      <span>Checkpoints <strong>${result.artifact.clash.checkpoints.length}</strong></span>
      <span>P1 cards <strong>${state.p1Deck.length + state.p1Discard.length}</strong></span>
      <span>P2 cards <strong>${state.p2Deck.length + state.p2Discard.length}</strong></span>
    </div>
  `;
  document.querySelector('#rewards-panel')!.innerHTML = renderRewards(result.cabinetGrant);
  document.querySelector('#visual-panel')!.innerHTML = `
    <p class="eyebrow">Second Wind discard checkpoint</p>
    <h2>${result.artifact.clash.checkpoints.length ? 'Checkpoint captured' : 'No checkpoint reached'}</h2>
    <p>${result.artifact.clash.checkpoints.length ? `Offered ${result.artifact.clash.checkpoints[0].offeredCardIds.length} cards to Player ${result.artifact.clash.checkpoints[0].recipient}; lowest-value discards were resolved deterministically.` : 'The auto-clash did not exhaust a deck in this chapter.'}</p>
  `;
  document.querySelector('#timeline-panel')!.innerHTML = renderTimeline(result);
  const rows = result.artifact.clash.events.slice(0, 18).map((event) => `
    <tr><td>${event.index}</td><td>${escapeHtml(event.type)}</td><td>${escapeHtml(event.winner ?? '—')}</td><td>${event.p1Cards}/${event.p2Cards}</td><td>${event.winProbability}</td></tr>`
  ).join('');
  document.querySelector('#events-panel')!.innerHTML = `
    <p class="eyebrow">Auto-clash ledger</p><h2>Deterministic rounds</h2>
    <table><thead><tr><th>#</th><th>Type</th><th>Winner</th><th>P1/P2 cards</th><th>P1 win probability</th></tr></thead><tbody>${rows}</tbody></table>
  `;
}

function renderSmuggler(result: CartridgeSimulationResult<SmugglerSimulationArtifact>): void {
  const state = result.artifact.state;
  document.querySelector('#state-panel')!.innerHTML = `
    <p class="eyebrow">Smuggler cartridge state</p>
    <h2>${escapeHtml(state.status)} · ${escapeHtml(state.nodeId)}</h2>
    <div class="stats-grid">
      <span>Score <strong>${state.score}</strong></span>
      <span>Hull <strong>${state.hullIntegrity}</strong></span>
      <span>Tether <strong>${state.logisticsTether}</strong></span>
      <span>Heat <strong>${state.heat}</strong></span>
      <span>Contraband <strong>${state.contrabandHoldCount}</strong></span>
      <span>Pivot <strong>${state.renegadePivotUsed ? 'used' : 'available'}</strong></span>
      <span>Heist stubs <strong>${result.artifact.heistPayouts.length}</strong></span>
      <span>Chart nodes <strong>${result.artifact.chart.nodeCount}</strong></span>
    </div>
  `;
  document.querySelector('#rewards-panel')!.innerHTML = renderRewards(result.cabinetGrant);
  document.querySelector('#visual-panel')!.innerHTML = `
    <p class="eyebrow">2D WebGL vector reel renderer</p>
    <h2>Branching star chart</h2>
    <div class="canvas-wrap"><canvas id="star-chart-canvas" width="960" height="540"></canvas></div>
    <ol class="event-log">${state.log.slice(-8).map((entry) => `<li>${escapeHtml(entry)}</li>`).join('')}</ol>
  `;
  const canvas = document.querySelector<HTMLCanvasElement>('#star-chart-canvas');
  if (canvas) {
    try {
      new WebGlVectorReelRenderer(canvas).render(buildStarChartVectorScene(result.artifact.chart, state));
    } catch {
      const context = canvas.getContext('2d');
      if (context) {
        context.fillStyle = '#071021';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = '#9ef4d1';
        context.font = '18px sans-serif';
        context.fillText('WebGL unavailable; deterministic scene data generated.', 24, 48);
      }
    }
  }
  document.querySelector('#timeline-panel')!.innerHTML = renderTimeline(result);
  const rows = result.steps.map((step) => `
    <tr><td>${step.rollIndex}</td><td>${escapeHtml(String(step.boardState?.nodeType ?? 'node'))}</td><td>${step.hullIntegrity ?? '—'}</td><td>${step.contrabandHoldCount ?? 0}</td><td>${step.winProbability}</td><td>${step.score}</td></tr>`
  ).join('');
  document.querySelector('#events-panel')!.innerHTML = `
    <p class="eyebrow">Tactical force rolls</p><h2>Spatial risk ledger</h2>
    <table><thead><tr><th>Roll</th><th>Node</th><th>Hull</th><th>Contraband</th><th>Win probability</th><th>Score</th></tr></thead><tbody>${rows}</tbody></table>
  `;
}

// A match ID identifies one immutable run. When the user has not explicitly
// typed an ID, every run attempt is a new match and gets a fresh identity, so
// changing seeds can never silently collide with an earlier run's rewards.
// Once the user edits the field, their ID is used verbatim and the cabinet
// bridge rejects conflicting reruns honestly instead of dropping them.
let matchIdCustomized = false;
let runAttemptCounter = 0;

function resolveMatchId(): string {
  const input = document.querySelector<HTMLInputElement>('#match-id')!;
  if (matchIdCustomized && input.value.trim()) {
    return input.value.trim();
  }
  runAttemptCounter += 1;
  const generated = `match-${Date.now().toString(36)}-${runAttemptCounter}`;
  input.value = generated;
  return generated;
}

async function runSelectedCartridge(): Promise<void> {
  const status = document.querySelector('#run-status')!;
  const results = document.querySelector('#results')!;
  status.textContent = 'Resolving deterministic rolls…';
  results.classList.add('hidden');
  try {
    const config = {
      rootSeed: document.querySelector<HTMLInputElement>('#root-seed')!.value.trim() || 'sunshade-demo-seed',
      matchId: resolveMatchId(),
      playerId: document.querySelector<HTMLInputElement>('#player-id')!.value.trim() || 'Tymz',
      rollCount: Number(document.querySelector<HTMLInputElement>('#roll-count')!.value) || 15,
      cabinetBridge,
    };
    if (selectedCartridge === 'war-second-wind') {
      const result = await simulateWarSecondWindCartridge({ ...config, shufflePerformance: currentPerformance() });
      renderWar(result);
    } else {
      const result = await simulateSectorSmugglerCartridge(config);
      renderSmuggler(result);
    }
    results.classList.remove('hidden');
    status.textContent = 'Cartridge run complete.';
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : String(error);
  }
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-cartridge]')) {
  button.addEventListener('click', () => {
    selectedCartridge = button.dataset.cartridge as CartridgeChoice;
    for (const other of document.querySelectorAll('[data-cartridge]')) other.classList.toggle('active', other === button);
    document.querySelector('#shuffle-panel')?.classList.toggle('hidden', selectedCartridge !== 'war-second-wind');
  });
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-shuffle]')) {
  button.addEventListener('click', () => {
    selectedShuffle = button.dataset.shuffle as ShuffleMinigameId;
    for (const other of document.querySelectorAll('[data-shuffle]')) other.classList.toggle('active', other === button);
  });
}

const tapPad = document.querySelector<HTMLDivElement>('#tap-pad')!;
tapPad.addEventListener('pointerdown', (event) => {
  if (tapTimes.length === 0) tapStartedAt = performance.now();
  const elapsed = Math.round(performance.now() - tapStartedAt);
  tapTimes.push(elapsed);
  const rect = tapPad.getBoundingClientRect();
  tapPoints.push({
    x: (event.clientX - rect.left) / rect.width,
    y: (event.clientY - rect.top) / rect.height,
    timestampMs: elapsed,
  });
  document.querySelector('#tap-count')!.textContent = `${tapTimes.length} taps`;
  const score = scoreShufflePerformance(currentPerformance());
  document.querySelector('#shuffle-score')!.textContent = `${score.minigameId}: ${score.rawScore.toFixed(1)}/100`;
});

document.querySelector('#clear-taps')!.addEventListener('click', () => {
  tapTimes = [];
  tapPoints = [];
  document.querySelector('#tap-count')!.textContent = '0 taps';
  document.querySelector('#shuffle-score')!.textContent = 'No shuffle performance scored yet.';
});

document.querySelector('#run-cartridge')!.addEventListener('click', () => {
  void runSelectedCartridge();
});

document.querySelector<HTMLInputElement>('#match-id')!.addEventListener('input', () => {
  matchIdCustomized = true;
});
