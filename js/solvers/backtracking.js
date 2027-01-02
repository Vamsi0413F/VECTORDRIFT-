import { cloneState, getValidMoves, applyMove, undoMove } from '../engine.js';

// Pure Backtracking solver (no pruning)
export function solveBacktracking(initialState) {
  const startTime = performance.now();
  const state = cloneState(initialState);

  let bestScore = state.score;
  let bestMoves = [];
  let positionsExplored = 0;
  const currentMoves = [];

  function copyArray(arr) {
    const copy = [];
    for (let i = 0; i < arr.length; i++) {
      copy.push(arr[i]);
    }
    return copy;
  }

  function dfs() {
    positionsExplored = positionsExplored + 1;

    if (state.score > bestScore) {
      bestScore = state.score;
      bestMoves = copyArray(currentMoves);
    }

    if (state.movesLeft <= 0) {
      return;
    }

    const validMoves = getValidMoves(state);
    for (let i = 0; i < validMoves.length; i++) {
      const sim = validMoves[i];

      // Try move
      applyMove(state, sim);
      currentMoves.push(sim.dirIndex);

      // Recurse
      dfs();

      // Undo move
      currentMoves.pop();
      undoMove(state);
    }
  }

  dfs();

  return {
    solverId: 'backtracking',
    solverName: 'Backtracking',
    bestScore: bestScore,
    bestMoves: bestMoves,
    positionsExplored: positionsExplored,
    branchesPruned: 0,
    timeMs: performance.now() - startTime,
  };
}
