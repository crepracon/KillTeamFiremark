// Turn order for a game. The table rolls initiative; the app only tracks
// whose turn it is.
//
//   game.turnOrder – side indexes, first player first. A side the host has
//                    sat out is simply left off the list.
//   game.turnPos   – turns passed since the phase began. The current player is
//                    turnOrder[turnPos % turnOrder.length], so 0 means nobody
//                    has passed yet.
//
// Games started before this existed have neither field and use side order.

export function getTurnOrder(game) {
  const count = game?.sides?.length || 0;
  const raw = Array.isArray(game?.turnOrder) ? game.turnOrder : [];
  const order = [...new Set(raw)].filter((i) => Number.isInteger(i) && i >= 0 && i < count);
  return order.length ? order : Array.from({ length: count }, (_, i) => i);
}

export const getTurnPos = (game) => (Number.isInteger(game?.turnPos) && game.turnPos > 0 ? game.turnPos : 0);

export function currentSideIdx(game) {
  const order = getTurnOrder(game);
  return order[getTurnPos(game) % order.length];
}

// The side that passed last, or null if nobody has passed this phase.
export function previousSideIdx(game) {
  const order = getTurnOrder(game);
  const pos = getTurnPos(game);
  return pos > 0 ? order[(pos - 1) % order.length] : null;
}

export function moveItem(list, index, step) {
  const to = index + step;
  if (to < 0 || to >= list.length) return list;
  const next = list.slice();
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

// New turnPos after the order is edited mid-phase: whoever's turn it is keeps
// it. If they were sat out, the next player from the old order takes over.
export function turnPosAfterReorder(game, newOrder) {
  const oldOrder = getTurnOrder(game);
  const pos = getTurnPos(game);
  let at = -1;
  for (let step = 0; step < oldOrder.length && at < 0; step++) {
    at = newOrder.indexOf(oldOrder[(pos + step) % oldOrder.length]);
  }
  if (at < 0) at = 0;
  // Keep Back available if someone had already passed.
  return pos > 0 && at === 0 ? newOrder.length : at;
}

// Side indexes shift down when a lobby slot is removed.
export function turnOrderWithout(game, removed) {
  return getTurnOrder(game).filter((i) => i !== removed).map((i) => (i > removed ? i - 1 : i));
}
