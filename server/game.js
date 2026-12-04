// Pure game logic. No sockets, no I/O, so it is easy to test.
// The server owns this state; clients only send actions.

export const COLORS = ['red', 'yellow', 'green', 'blue'];

export class GameError extends Error {}

export function createDeck() {
  const deck = [];
  let id = 0;
  const add = (color, value, n = 1) => {
    for (let i = 0; i < n; i++) deck.push({ id: id++, color, value });
  };
  for (const c of COLORS) {
    add(c, '0');
    for (let n = 1; n <= 9; n++) add(c, String(n), 2);
    for (const v of ['skip', 'reverse', 'draw2']) add(c, v, 2);
  }
  add('wild', 'wild', 4);
  add('wild', 'wild4', 4);
  return deck; // 108 cards
}

export function shuffle(arr, rng = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function createGame(players, rng = Math.random) {
  if (players.length < 2 || players.length > 10) {
    throw new GameError('A game needs 2 to 10 players');
  }
  const pile = shuffle(createDeck(), rng);
  // Start with a number card so no opening action needs special handling.
  const start = pile.splice(pile.findIndex((c) => /^\d$/.test(c.value)), 1)[0];
  const game = {
    players: players.map((p) => ({ id: p.id, name: p.name, hand: [], saidUno: false })),
    drawPile: pile,
    discard: [start],
    color: start.color,
    current: 0,
    direction: 1,
    drawnId: null, // card just drawn this turn (the only one that may be played)
    pending: 0, // stacked +2/+4 the next player must answer or draw
    pendingKind: null,
    unoVulnerable: null, // player id who can be caught for not saying UNO
    awaitSwap: null, // player id who played a 7 and still has to pick who to swap with
    lastSwap: null, // { seq, moves: [[fromId, toId], ...] } the last hands that changed owner, so clients can animate it
    status: 'playing',
    winner: null,
  };
  for (let i = 0; i < 7; i++) for (const p of game.players) p.hand.push(game.drawPile.pop());
  return game;
}

export const topCard = (game) => game.discard[game.discard.length - 1];

export function isPlayable(game, card) {
  return card.color === 'wild' || card.color === game.color || card.value === topCard(game).value;
}

function takeCards(game, player, n, rng = Math.random) {
  for (let i = 0; i < n; i++) {
    if (game.drawPile.length === 0) {
      const top = game.discard.pop();
      game.drawPile = shuffle(game.discard, rng);
      game.discard = [top];
    }
    if (game.drawPile.length === 0) break; // every card is in hands
    player.hand.push(game.drawPile.pop());
  }
}

const playerAt = (game, steps) => {
  const n = game.players.length;
  return game.players[(((game.current + game.direction * steps) % n) + n) % n];
};

function advance(game, steps = 1) {
  const n = game.players.length;
  game.current = (((game.current + game.direction * steps) % n) + n) % n;
  game.drawnId = null;
}

function requireTurn(game, playerId) {
  if (game.status !== 'playing') throw new GameError('The game is over');
  const p = game.players[game.current];
  if (p.id !== playerId) throw new GameError('It is not your turn');
  return p;
}

export function playCard(game, playerId, cardId, chosenColor, target, rng = Math.random) {
  if (game.status !== 'playing') throw new GameError('The game is over');
  if (game.awaitSwap) throw new GameError('Waiting for a 7 swap');
  const idx = game.players.findIndex((x) => x.id === playerId);
  const p = game.players[idx];
  if (!p) throw new GameError('You are not in this game');
  const card = p.hand.find((c) => c.id === cardId);
  if (!card) throw new GameError('You do not have that card');
  const top = topCard(game);
  const jump = idx !== game.current;
  if (jump) {
    // Jump-In: an identical card (same color and value) can be played out of turn
    if (game.pending) throw new GameError('Jump-In is not allowed now');
    if (card.color !== top.color || card.value !== top.value) throw new GameError('Jump-In needs an identical card');
  } else if (game.pending) {
    // Stacking: answer +2 with +2, or +4 with +4, otherwise draw
    if (card.value !== game.pendingKind) throw new GameError('Stack another +' + (game.pendingKind === 'draw2' ? '2' : '4') + ' or draw');
  } else {
    if (game.drawnId !== null && card.id !== game.drawnId) throw new GameError('You can only play the card you just drew');
    if (!isPlayable(game, card)) throw new GameError('That card cannot be played now');
  }
  if (card.color === 'wild' && !COLORS.includes(chosenColor)) throw new GameError('Choose a color');
  let swapWith = null;
  // A 7 may name its target now, or be placed first and the target picked afterwards with chooseSwap
  if (card.value === '7' && target != null) {
    swapWith = game.players.find((x) => x.id === target);
    if (!swapWith || swapWith.id === playerId) throw new GameError('Choose a player to swap hands with');
  }

  p.hand = p.hand.filter((c) => c.id !== cardId);
  game.discard.push(card);
  game.color = card.color === 'wild' ? chosenColor : card.color;
  game.unoVulnerable = null;
  if (jump) {
    game.current = idx;
    game.drawnId = null;
  }

  if (p.hand.length === 0) {
    game.status = 'finished';
    game.winner = p.id;
    return game;
  }
  if (p.hand.length === 1 && !p.saidUno) game.unoVulnerable = p.id;
  if (p.hand.length > 1) p.saidUno = false;

  switch (card.value) {
    case 'skip':
      advance(game, 2);
      break;
    case 'reverse':
      game.direction *= -1;
      advance(game, game.players.length === 2 ? 2 : 1); // acts like skip with 2 players
      break;
    case 'draw2':
    case 'wild4':
      game.pending += card.value === 'draw2' ? 2 : 4;
      game.pendingKind = card.value;
      advance(game, 1);
      // A victim who can't stack takes the cards straight away (the client deals them in one by one)
      // and loses the turn; one who can stack keeps the choice.
      {
        const v = game.players[game.current];
        if (!v.hand.some((c) => c.value === game.pendingKind)) {
          takeCards(game, v, game.pending, rng);
          game.pending = 0;
          game.pendingKind = null;
          advance(game, 1);
        }
      }
      break;
    case '7': {
      if (!swapWith) {
        game.awaitSwap = p.id;
        syncUno(game);
        return game;
      }
      swapHands(game, p, swapWith);
      advance(game, 1);
      break;
    }
    case '0': {
      const n = game.players.length;
      const hands = game.players.map((x) => x.hand);
      const from = game.players.map((x, i) => game.players[(((i - game.direction) % n) + n) % n].id);
      game.players.forEach((x, i) => (x.hand = hands[(((i - game.direction) % n) + n) % n]));
      noteSwap(game, game.players.map((x, i) => [from[i], x.id]));
      game.unoVulnerable = null;
      game.players.forEach((x) => (x.saidUno = false));
      advance(game, 1);
      break;
    }
    default:
      advance(game, 1);
  }
  syncUno(game);
  return game;
}

function noteSwap(game, moves) {
  game.lastSwap = { seq: ((game.lastSwap && game.lastSwap.seq) || 0) + 1, moves };
}

function swapHands(game, a, b) {
  [a.hand, b.hand] = [b.hand, a.hand];
  game.unoVulnerable = null;
  game.players.forEach((x) => (x.saidUno = false));
  noteSwap(game, [[a.id, b.id], [b.id, a.id]]);
}

// The player who placed a 7 picks who to swap hands with; then play moves on.
export function chooseSwap(game, playerId, target) {
  if (game.status !== 'playing') throw new GameError('The game is over');
  if (game.awaitSwap !== playerId) throw new GameError('There is nothing to swap');
  const p = game.players.find((x) => x.id === playerId);
  const other = game.players.find((x) => x.id === target);
  if (!other || other.id === playerId) throw new GameError('Choose a player to swap hands with');
  swapHands(game, p, other);
  game.awaitSwap = null;
  advance(game, 1);
  syncUno(game);
  return game;
}

// UNO is called automatically: whoever is down to one card has said it, so nobody can be caught.
function syncUno(game) {
  game.players.forEach((x) => (x.saidUno = x.hand.length === 1));
  game.unoVulnerable = null;
}

export function drawCard(game, playerId, rng = Math.random) {
  const p = requireTurn(game, playerId);
  if (game.awaitSwap) throw new GameError('Waiting for a 7 swap');
  if (game.pending) {
    takeCards(game, p, game.pending, rng);
    game.pending = 0;
    game.pendingKind = null;
    advance(game, 1);
    syncUno(game);
    return game;
  }
  if (game.drawnId !== null) throw new GameError('You already drew. Play that card or pass');
  game.unoVulnerable = null;
  const before = p.hand.length;
  takeCards(game, p, 1, rng);
  const drew = p.hand.length > before ? p.hand[p.hand.length - 1] : null;
  if (drew && isPlayable(game, drew)) game.drawnId = drew.id;
  else advance(game, 1);
  syncUno(game);
  return game;
}

export function passTurn(game, playerId) {
  requireTurn(game, playerId);
  if (game.awaitSwap) throw new GameError('Waiting for a 7 swap');
  if (game.drawnId === null) throw new GameError('Draw a card before passing');
  game.unoVulnerable = null;
  advance(game, 1);
  return game;
}

export function sayUno(game, playerId) {
  const p = game.players.find((x) => x.id === playerId);
  if (!p || game.status !== 'playing') throw new GameError('Cannot say UNO now');
  if (p.hand.length > 2) throw new GameError('You can only say UNO with 2 or fewer cards');
  p.saidUno = true;
  if (game.unoVulnerable === playerId) game.unoVulnerable = null;
  return game;
}

export function catchUno(game, catcherId, targetId, rng = Math.random) {
  if (game.status !== 'playing') throw new GameError('The game is over');
  if (catcherId === targetId || game.unoVulnerable !== targetId) {
    throw new GameError('Nobody to catch');
  }
  const target = game.players.find((x) => x.id === targetId);
  takeCards(game, target, 2, rng);
  game.unoVulnerable = null;
  return game;
}

// What one player is allowed to see: their own hand, only counts for others.
export function viewFor(game, playerId) {
  const me = game.players.find((p) => p.id === playerId);
  return {
    players: game.players.map((p) => ({
      id: p.id,
      name: p.name,
      count: p.hand.length,
      saidUno: p.saidUno,
    })),
    hand: me ? me.hand : [],
    top: topCard(game),
    color: game.color,
    current: game.players[game.current].id,
    direction: game.direction,
    drawnId: game.drawnId,
    pending: game.pending,
    pendingKind: game.pendingKind,
    drawCount: game.drawPile.length,
    status: game.status,
    winner: game.winner,
    canCatch: game.unoVulnerable,
    awaitSwap: game.awaitSwap,
    lastSwap: game.lastSwap,
  };
}
