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
    unoVulnerable: null, // player id who can be caught for not saying UNO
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

export function playCard(game, playerId, cardId, chosenColor, rng = Math.random) {
  const p = requireTurn(game, playerId);
  const card = p.hand.find((c) => c.id === cardId);
  if (!card) throw new GameError('You do not have that card');
  if (game.drawnId !== null && card.id !== game.drawnId) {
    throw new GameError('You can only play the card you just drew');
  }
  if (!isPlayable(game, card)) throw new GameError('That card cannot be played now');
  if (card.color === 'wild' && !COLORS.includes(chosenColor)) throw new GameError('Choose a color');

  p.hand = p.hand.filter((c) => c.id !== cardId);
  game.discard.push(card);
  game.color = card.color === 'wild' ? chosenColor : card.color;
  game.unoVulnerable = null;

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
      takeCards(game, playerAt(game, 1), 2, rng);
      advance(game, 2);
      break;
    case 'wild4':
      takeCards(game, playerAt(game, 1), 4, rng);
      advance(game, 2);
      break;
    default:
      advance(game, 1);
  }
  return game;
}

export function drawCard(game, playerId, rng = Math.random) {
  const p = requireTurn(game, playerId);
  if (game.drawnId !== null) throw new GameError('You already drew. Play that card or pass');
  game.unoVulnerable = null;
  const before = p.hand.length;
  takeCards(game, p, 1, rng);
  const drew = p.hand.length > before ? p.hand[p.hand.length - 1] : null;
  if (drew && isPlayable(game, drew)) game.drawnId = drew.id;
  else advance(game, 1);
  return game;
}

export function passTurn(game, playerId) {
  requireTurn(game, playerId);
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
    drawCount: game.drawPile.length,
    status: game.status,
    winner: game.winner,
    canCatch: game.unoVulnerable,
  };
}
