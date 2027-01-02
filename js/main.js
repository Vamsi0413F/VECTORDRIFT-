import {
  CELL,
  DIRECTIONS,
  createGameState,
  simulateSlide,
  applyMove,
  undoMove,
} from './engine.js';
import { LEVELS } from './levels.js';
import { SOLVERS } from './solvers/registry.js';

// DOM Elements
const levelSelect = document.getElementById('level-select');
const levelDesc = document.getElementById('level-desc');
const boardEl = document.getElementById('board');
const overlaySvg = document.getElementById('overlay-svg');
const effectsLayer = document.getElementById('effects-layer');
const ballEl = document.getElementById('ball');
const scoreEl = document.getElementById('score-value');
const optimalEl = document.getElementById('optimal-value');
const movesEl = document.getElementById('moves-value');
const undoBtn = document.getElementById('undo-btn');
const dpadUndoBtn = document.getElementById('dpad-undo-btn');
const restartBtn = document.getElementById('restart-btn');
const dpadEl = document.getElementById('dpad');
const solverSelect = document.getElementById('solver-select');
const solveBtn = document.getElementById('solve-btn');
const cancelBtn = document.getElementById('cancel-btn');
const replayBtn = document.getElementById('replay-btn');
const solverStatusEl = document.getElementById('solver-status');
const comparisonBody = document.getElementById('comparison-body');

let currentLevel = LEVELS[0];
let state = createGameState(currentLevel);
let isAnimating = false;
let activeWorker = null;
let lastSolution = null;
const comparisonResults = new Map();

// Populate dropdowns
for (const lvl of LEVELS) {
  const opt = document.createElement('option');
  opt.value = lvl.id;
  opt.textContent = lvl.name;
  levelSelect.appendChild(opt);
}
for (const solver of SOLVERS) {
  const opt = document.createElement('option');
  opt.value = solver.id;
  opt.textContent = solver.name;
  solverSelect.appendChild(opt);
}

const MINE_SVG = `
  <svg class="mine-icon" viewBox="0 0 32 32" aria-hidden="true">
    <circle cx="16" cy="16" r="8" fill="#312e2b" stroke="#fff" stroke-width="1"/>
    <path d="M16 2v5M16 25v5M2 16h5M25 16h5M6.1 6.1l3.5 3.5M22.4 22.4l3.5 3.5M25.9 6.1l-3.5 3.5M9.6 22.4l-3.5 3.5"
          stroke="#1f2937" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="16" cy="16" r="3" fill="#fa412d"/>
  </svg>
`;

function getCellCenter(r, c) {
  const cellEl = boardEl.querySelector(`.cell[data-r="${r}"][data-c="${c}"]`);
  if (!cellEl) return { x: 0, y: 0 };
  return {
    x: cellEl.offsetLeft + cellEl.offsetWidth / 2,
    y: cellEl.offsetTop + cellEl.offsetHeight / 2,
  };
}

function positionBall(r, c) {
  const cellEl = boardEl.querySelector(`.cell[data-r="${r}"][data-c="${c}"]`);
  if (!cellEl) return;
  const x = cellEl.offsetLeft + (cellEl.offsetWidth - ballEl.offsetWidth) / 2;
  const y = cellEl.offsetTop + (cellEl.offsetHeight - ballEl.offsetHeight) / 2;
  ballEl.style.transform = `translate(${x}px, ${y}px)`;
}

function renderBoard() {
  boardEl.innerHTML = '';
  const { rows, cols, grid, collectedKeys } = state;
  const files = 'abcdefghij';

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = grid[r][c];
      const div = document.createElement('div');
      div.className = `cell ${(r + c) % 2 === 0 ? 'light' : 'dark'}`;
      div.dataset.r = r;
      div.dataset.c = c;

      if (c === 0) {
        const rank = document.createElement('span');
        rank.className = 'coord-rank';
        rank.textContent = String(rows - r);
        div.appendChild(rank);
      }
      if (r === rows - 1) {
        const file = document.createElement('span');
        file.className = 'coord-file';
        file.textContent = files[c];
        div.appendChild(file);
      }

      if (cell.type === CELL.WALL) {
        div.classList.add('wall');
      } else if (cell.type === CELL.STOP) {
        const ring = document.createElement('div');
        ring.className = 'stop-ring';
        div.appendChild(ring);
      } else if (cell.type === CELL.GEM) {
        div.classList.add('gem', `gem-${cell.value}`);
        const diamond = document.createElement('div');
        diamond.className = 'gem-diamond';
        diamond.textContent = cell.value;
        div.appendChild(diamond);
        if (collectedKeys.has(`${r},${c}`)) {
          div.classList.add('collected');
        }
      } else if (cell.type === CELL.MINE) {
        div.classList.add('mine');
        div.insertAdjacentHTML('beforeend', MINE_SVG);
      } else if (cell.type === CELL.BOOST) {
        const arrow = document.createElement('span');
        arrow.className = 'boost-arrow';
        arrow.textContent = DIRECTIONS[cell.dir].arrow;
        div.appendChild(arrow);
      }

      boardEl.appendChild(div);
    }
  }

  positionBall(state.ball.r, state.ball.c);
  updateHUD();
  renderMoves();
}

function updateHUD() {
  scoreEl.textContent = state.score;
  movesEl.textContent = state.movesLeft;
  const noHistory = state.history.length === 0;
  undoBtn.disabled = isAnimating || noHistory;
  dpadUndoBtn.disabled = isAnimating || noHistory;
  restartBtn.disabled = isAnimating;
}

function clearSolutionVisuals() {
  overlaySvg.innerHTML = '';
}

function spawnBurst(r, c, isMine) {
  const center = getCellCenter(r, c);
  const ring = document.createElement('div');
  ring.className = isMine ? 'burst-ring mine-hit' : 'burst-ring';
  ring.style.left = `${center.x}px`;
  ring.style.top = `${center.y}px`;
  effectsLayer.appendChild(ring);
  setTimeout(() => ring.remove(), 450);
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function drawTrailSegment(from, to) {
  const p1 = getCellCenter(from.r, from.c);
  const p2 = getCellCenter(to.r, to.c);
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  line.setAttribute('x1', p1.x);
  line.setAttribute('y1', p1.y);
  line.setAttribute('x2', p2.x);
  line.setAttribute('y2', p2.y);
  line.setAttribute('stroke', 'rgba(56, 189, 248, 0.7)');
  line.setAttribute('stroke-width', '4');
  line.setAttribute('stroke-linecap', 'round');
  overlaySvg.appendChild(line);
  return line;
}

const moveLog = [];
let audio;

function beep(freq, seconds, type = 'sine') {
  audio = audio || new AudioContext();
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  tone.type = type;
  tone.frequency.value = freq;
  volume.gain.setValueAtTime(0.15, audio.currentTime);
  volume.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + seconds);
  tone.connect(volume).connect(audio.destination);
  tone.start();
  tone.stop(audio.currentTime + seconds);
}

function squareName(pos) {
  return String.fromCharCode(97 + pos.c) + (state.rows - pos.r);
}

// Only the first history.length entries are shown, so Undo and Restart just work
function renderMoves() {
  const moves = moveLog.slice(0, state.history.length);
  document.getElementById('move-list').innerHTML = moves.map(move => `<li>${move.text}</li>`).join('');
  const last = moves[moves.length - 1];
  for (const pos of last ? [last.from, last.to] : []) {
    boardEl.querySelector(`.cell[data-r="${pos.r}"][data-c="${pos.c}"]`).classList.add('last');
  }
}

async function handleMove(dirIndex, isReplay = false) {
  if (isAnimating) return;
  if (!isReplay) {
    clearSolutionVisuals();
  }
  const sim = simulateSlide(state, dirIndex);
  if (!sim.valid) return;

  isAnimating = true;
  updateHUD();
  beep(220, 0.12, 'triangle');

  const tempLines = [];
  for (let i = 1; i < sim.path.length; i++) {
    const prev = sim.path[i - 1];
    const next = sim.path[i];
    if (!isReplay) {
      tempLines.push(drawTrailSegment(prev, next));
    }
    positionBall(next.r, next.c);
    await sleep(65);

    const key = `${next.r},${next.c}`;
    const cellEl = boardEl.querySelector(`.cell[data-r="${next.r}"][data-c="${next.c}"]`);
    if (cellEl && cellEl.classList.contains('gem') && !state.collectedKeys.has(key)) {
      cellEl.classList.add('collected');
      spawnBurst(next.r, next.c, false);
      beep(880, 0.2);
    }
  }

  if (sim.hitMine) {
    spawnBurst(sim.endBall.r, sim.endBall.c, true);
    beep(90, 0.4, 'sawtooth');
  }

  if (!isReplay) {
    setTimeout(() => tempLines.forEach(l => l.remove()), 250);
  }

  let gained = 0;
  for (const key of sim.collectedNow) {
    const [r, c] = key.split(',');
    gained += state.grid[r][c].value;
  }
  const from = { ...state.ball };
  const text = `${squareName(from)} → ${squareName(sim.endBall)}${gained ? ` +${gained}` : ''}${sim.hitMine ? ' 💥' : ''}`;
  moveLog[state.history.length] = { from, to: { ...sim.endBall }, text };

  applyMove(state, sim);
  isAnimating = false;
  renderBoard();
}

function loadLevel(levelId) {
  cancelSolver();
  clearSolutionVisuals();
  currentLevel = LEVELS.find(l => l.id === levelId) || LEVELS[0];
  levelDesc.textContent = currentLevel.description;
  state = createGameState(currentLevel);
  lastSolution = null;
  comparisonResults.clear();
  optimalEl.textContent = '—';
  replayBtn.disabled = true;
  solverStatusEl.textContent = 'Ready';
  renderComparisonTable();
  renderBoard();
}

function cancelSolver() {
  if (activeWorker) {
    activeWorker.terminate();
    activeWorker = null;
    solveBtn.disabled = false;
    cancelBtn.disabled = true;
    solverStatusEl.textContent = 'Cancelled';
  }
}

function runSolver() {
  if (activeWorker || isAnimating) return;

  const selectedId = solverSelect.value;
  const queue = [selectedId];
  for (const s of SOLVERS) {
    if (s.id !== selectedId && !comparisonResults.has(s.id)) {
      queue.push(s.id);
    }
  }

  solveBtn.disabled = true;
  cancelBtn.disabled = false;

  const startState = createGameState(currentLevel);
  const stateData = {
    ...startState,
    collectedKeys: Array.from(startState.collectedKeys),
  };

  function runNext(index) {
    if (index >= queue.length) {
      activeWorker = null;
      solveBtn.disabled = false;
      cancelBtn.disabled = true;
      return;
    }

    const solverId = queue[index];
    solverStatusEl.textContent = `Solving (${solverId})...`;
    activeWorker = new Worker('js/worker.js', { type: 'module' });

    activeWorker.onmessage = (event) => {
      const { result, error } = event.data;
      activeWorker.terminate();
      activeWorker = null;

      if (error) {
        solveBtn.disabled = false;
        cancelBtn.disabled = true;
        solverStatusEl.textContent = `Error: ${error}`;
        return;
      }

      if (solverId === selectedId) {
        lastSolution = result;
        optimalEl.textContent = result.bestScore;
        replayBtn.disabled = result.bestMoves.length === 0;
      }
      comparisonResults.set(result.solverId, result);
      renderComparisonTable();
      solverStatusEl.textContent = `Done (${result.timeMs.toFixed(1)} ms)`;
      runNext(index + 1);
    };

    activeWorker.onerror = (err) => {
      activeWorker.terminate();
      activeWorker = null;
      solveBtn.disabled = false;
      cancelBtn.disabled = true;
      solverStatusEl.textContent = `Worker error: ${err.message}`;
    };

    activeWorker.postMessage({ solverId, stateData });
  }

  runNext(0);
}

function renderComparisonTable() {
  if (comparisonResults.size === 0) {
    comparisonBody.innerHTML =
      '<tr><td colspan="5" class="empty-row">Run Solve (Enter) to compare</td></tr>';
    return;
  }

  comparisonBody.innerHTML = '';
  for (const res of comparisonResults.values()) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${res.solverName}</td>
      <td><strong>${res.bestScore}</strong></td>
      <td>${res.positionsExplored.toLocaleString()}</td>
      <td>${res.branchesPruned.toLocaleString()}</td>
      <td>${res.timeMs.toFixed(1)}</td>
    `;
    comparisonBody.appendChild(tr);
  }
}

function performUndo() {
  if (isAnimating) return;
  clearSolutionVisuals();
  if (undoMove(state)) {
    renderBoard();
  }
}

function performRestart() {
  if (isAnimating) return;
  clearSolutionVisuals();
  state = createGameState(currentLevel);
  renderBoard();
}

// Event Listeners
levelSelect.addEventListener('change', (e) => loadLevel(e.target.value));
undoBtn.addEventListener('click', performUndo);
dpadUndoBtn.addEventListener('click', performUndo);
restartBtn.addEventListener('click', performRestart);

dpadEl.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-dir]');
  if (!btn) return;
  handleMove(Number(btn.dataset.dir));
});

boardEl.addEventListener('click', (e) => {
  const cell = e.target.closest('.cell');
  if (!cell) return;
  const r = Number(cell.dataset.r);
  const c = Number(cell.dataset.c);
  const dr = Math.sign(r - state.ball.r);
  const dc = Math.sign(c - state.ball.c);
  if (dr === 0 && dc === 0) return;

  const dir = DIRECTIONS.find(d => d.dr === dr && d.dc === dc);
  if (dir) handleMove(dir.id);
});

const KEY_TO_DIR = {
  '8': 0, 'w': 0, 'ArrowUp': 0,
  '9': 1, 'e': 1,
  '6': 2, 'd': 2, 'ArrowRight': 2,
  '3': 3, 'c': 3,
  '2': 4, 'x': 4, 'ArrowDown': 4,
  '1': 5, 'z': 5,
  '4': 6, 'a': 6, 'ArrowLeft': 6,
  '7': 7, 'q': 7,
};

