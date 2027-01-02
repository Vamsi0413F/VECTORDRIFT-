import { cloneState, getValidMoves, applyMove, undoMove, simulateSlide } from '../engine.js';

// Branch and Bound solver with BFS reachability upper bound
export function solveBranchAndBound(initialState) {
  const startTime = performance.now();
  const state = cloneState(initialState);
  const rows = state.rows;
  const cols = state.cols;

  let bestScore = state.score;
  let bestMoves = [];
  let positionsExplored = 0;
  let branchesPruned = 0;
  const currentMoves = [];
  const bfsCache = [];
  const emptySet = new Set();

  function make2DVisited() {
    const grid = [];
    for (let r = 0; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) {
        row.push(false);
      }
      grid.push(row);
    }
    return grid;
  }

  function getCachedGems(r, c, depth) {
    for (let i = 0; i < bfsCache.length; i++) {
      const entry = bfsCache[i];
      if (entry.r === r && entry.c === c && entry.depth === depth) {
        return entry.gems;
      }
    }
    return null;
  }

  // BFS over ball positions (1 move per slide, ignoring mine penalty)
  function getReachableGems(startR, startC, maxDepth) {
    const cached = getCachedGems(startR, startC, maxDepth);
    if (cached !== null) {
      return cached;
    }

    const reachableGems = [];
    const gemAdded = make2DVisited();
    const visited = make2DVisited();
    visited[startR][startC] = true;

    const queue = [{ r: startR, c: startC, depth: 0 }];
    let head = 0;

    const probeState = {
      rows: rows,
      cols: cols,
      grid: state.grid,
      ball: { r: 0, c: 0 },
      movesLeft: 1,
      collectedKeys: emptySet,
    };

    while (head < queue.length) {
      const item = queue[head];
      head = head + 1;
      if (item.depth >= maxDepth) {
        continue;
      }

      probeState.ball.r = item.r;
      probeState.ball.c = item.c;

      for (let d = 0; d < 8; d++) {
        const sim = simulateSlide(probeState, d);
        if (!sim.valid) {
          continue;
        }
        for (let k = 0; k < sim.collectedNow.length; k++) {
          const parts = sim.collectedNow[k].split(',');
          const gr = Number(parts[0]);
          const gc = Number(parts[1]);
          if (!gemAdded[gr][gc]) {
            gemAdded[gr][gc] = true;
            reachableGems.push({ r: gr, c: gc, key: sim.collectedNow[k] });
          }
        }
        if (!visited[sim.endBall.r][sim.endBall.c]) {
          visited[sim.endBall.r][sim.endBall.c] = true;
          queue.push({ r: sim.endBall.r, c: sim.endBall.c, depth: item.depth + 1 });
        }
      }
    }

    bfsCache.push({ r: startR, c: startC, depth: maxDepth, gems: reachableGems });
    return reachableGems;
  }

  function computeUpperBound() {
    const gems = getReachableGems(state.ball.r, state.ball.c, state.movesLeft);
    let potential = 0;
    for (let i = 0; i < gems.length; i++) {
      const g = gems[i];
      if (!state.collectedKeys.has(g.key)) {
        potential = potential + state.grid[g.r][g.c].value;
      }
    }
    return state.score + potential;
  }

  function insertionSortMoves(moves) {
    for (let i = 1; i < moves.length; i++) {
      const current = moves[i];
      let j = i - 1;
      while (j >= 0 && moves[j].gainedScore < current.gainedScore) {
        moves[j + 1] = moves[j];
        j = j - 1;
      }
      moves[j + 1] = current;
    }
  }

  function dfs() {
    positionsExplored = positionsExplored + 1;
    if (state.score > bestScore) {
      bestScore = state.score;
      bestMoves = [];
      for (let i = 0; i < currentMoves.length; i++) {
        bestMoves.push(currentMoves[i]);
      }
    }
    if (state.movesLeft <= 0) {
      return;
    }

    // Bound check: prune if reachable uncollected gems cannot beat bestScore
    if (computeUpperBound() <= bestScore) {
      branchesPruned = branchesPruned + 1;
      return;
    }

    const validMoves = getValidMoves(state);
    insertionSortMoves(validMoves);

    for (let i = 0; i < validMoves.length; i++) {
      applyMove(state, validMoves[i]);
      currentMoves.push(validMoves[i].dirIndex);
      dfs();
      currentMoves.pop();
      undoMove(state);
    }
  }

  dfs();

  return {
    solverId: 'branch-and-bound',
    solverName: 'Branch & Bound',
    bestScore: bestScore,
    bestMoves: bestMoves,
    positionsExplored: positionsExplored,
    branchesPruned: branchesPruned,
    timeMs: performance.now() - startTime,
  };
}
