import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from './game.js';

const seeded = (seed = 1) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const players = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
const card = (id, color, value) => ({ id, color, value });

function rigged(n = 3) {
  const g = G.createGame(players(n), seeded(7));
  g.discard = [card(900, 'red', '5')];
  g.color = 'red';
  return g;
}

test('deck has 108 cards with unique ids', () => {
  const d = G.createDeck();
  assert.equal(d.length, 108);
  assert.equal(new Set(d.map((c) => c.id)).size, 108);
});

test('deal gives 7 cards each and starts on a number', () => {
  const g = G.createGame(players(4), seeded());
  assert.ok(g.players.every((p) => p.hand.length === 7));
  assert.match(G.topCard(g).value, /^\d$/);
  assert.equal(g.drawPile.length + 28 + g.discard.length, 108);
});

test('cannot play out of turn or an unplayable card', () => {
  const g = rigged();
  g.players[0].hand = [card(1, 'blue', '9'), card(2, 'red', '1')];
  g.players[1].hand = [card(3, 'green', '2')];
  assert.throws(() => G.playCard(g, 'p1', 3), /Jump-In/); // out of turn is only allowed as a Jump-In
  assert.throws(() => G.playCard(g, 'p0', 1), /cannot be played/);
  G.playCard(g, 'p0', 2);
  assert.equal(g.current, 1);
});

test('skip, reverse and draw2 behave correctly', () => {
  let g = rigged(3);
  g.players[0].hand = [card(1, 'red', 'skip'), card(2, 'red', '1')];
  G.playCard(g, 'p0', 1);
  assert.equal(g.current, 2);

  g = rigged(3);
  g.players[0].hand = [card(1, 'red', 'reverse'), card(2, 'red', '1')];
  G.playCard(g, 'p0', 1);
  assert.equal(g.direction, -1);
  assert.equal(g.current, 2);

  g = rigged(3);
  g.players[0].hand = [card(1, 'red', 'draw2'), card(2, 'red', '1')];
  g.players[1].hand = [card(3, 'blue', '4')];
  G.playCard(g, 'p0', 1);
  // p1 can't stack, so the 2 cards are taken automatically and p1 loses the turn
  assert.equal(g.pending, 0);
  assert.equal(g.players[1].hand.length, 3);
  assert.equal(g.current, 2);
});

test('reverse acts like skip with two players', () => {
  const g = rigged(2);
  g.players[0].hand = [card(1, 'red', 'reverse'), card(2, 'red', '1')];
  G.playCard(g, 'p0', 1);
  assert.equal(g.current, 0);
});

test('wild with a colour named up front: wild4 makes next player draw 4', () => {
  const g = rigged(3);
  g.players[0].hand = [card(1, 'wild', 'wild4'), card(2, 'red', '1')];
  g.players[1].hand = [card(3, 'blue', '4')];
  assert.throws(() => G.playCard(g, 'p0', 1, 'pink'), /Choose a color/);
  G.playCard(g, 'p0', 1, 'blue');
  assert.equal(g.color, 'blue');
  assert.equal(g.pending, 0);
  assert.equal(g.players[1].hand.length, 5);
  assert.equal(g.current, 2);
});

test('a wild can be placed first, then its colour picked', () => {
  const g = rigged(3);
  g.players[0].hand = [card(1, 'wild', 'wild4'), card(2, 'red', '1')];
  g.players[1].hand = [card(3, 'blue', '4')];
  G.playCard(g, 'p0', 1);
  assert.equal(G.topCard(g).id, 1);
  assert.equal(g.awaitColor, 'p0');
  assert.equal(g.current, 0);
  assert.equal(g.players[1].hand.length, 1); // the +4 only hits once the colour is picked
  assert.throws(() => G.drawCard(g, 'p0'), /colour/);
  assert.throws(() => G.chooseColor(g, 'p1', 'red'), /no colour/);
  assert.throws(() => G.chooseColor(g, 'p0', 'pink'), /Choose a color/);
  G.chooseColor(g, 'p0', 'green');
  assert.equal(g.color, 'green');
  assert.equal(g.awaitColor, null);
  assert.equal(g.players[1].hand.length, 5);
  assert.equal(g.current, 2);
});

test('drawing a playable card lets you play it, otherwise turn passes', () => {
  const g = rigged(3);
  g.drawPile.push(card(50, 'red', '8'));
  G.drawCard(g, 'p0');
  assert.equal(g.current, 0);
  assert.equal(g.drawnId, 50);
  assert.throws(() => G.playCard(g, 'p0', g.players[0].hand[0].id), /just drew/);
  G.passTurn(g, 'p0');
  assert.equal(g.current, 1);

  g.drawPile.push(card(51, 'blue', '2'));
  G.drawCard(g, 'p1');
  assert.equal(g.current, 2);
});

test('empty hand wins the game', () => {
  const g = rigged();
  g.players[0].hand = [card(1, 'red', '2')];
  G.playCard(g, 'p0', 1);
  assert.equal(g.status, 'finished');
  assert.equal(g.winner, 'p0');
});

test('UNO is called automatically at one card and cleared when you draw', () => {
  const g = rigged();
  g.players[0].hand = [card(1, 'red', '2'), card(2, 'red', '3')];
  G.playCard(g, 'p0', 1);
  assert.equal(g.players[0].saidUno, true);
  assert.equal(g.unoVulnerable, null);
  assert.throws(() => G.catchUno(g, 'p1', 'p0'), /Nobody to catch/);
  g.current = 0;
  g.drawPile.push(card(60, 'blue', '9'));
  G.drawCard(g, 'p0');
  assert.equal(g.players[0].saidUno, false);
});

test('draw pile reshuffles from discard when empty', () => {
  const g = rigged();
  g.discard = [card(1, 'blue', '1'), card(2, 'blue', '2'), card(900, 'red', '5')];
  g.drawPile = [];
  G.drawCard(g, 'p0');
  assert.equal(G.topCard(g).id, 900);
  assert.equal(g.players[0].hand.length, 8);
  assert.equal(g.discard.length, 1);
});

test('view hides other players hands', () => {
  const g = G.createGame(players(3), seeded());
  const v = G.viewFor(g, 'p1');
  assert.equal(v.hand.length, 7);
  assert.ok(v.players.every((p) => !('hand' in p)));
});

test('stacking: +2 on +2 grows the penalty, anything else is refused', () => {
  const g = rigged(3);
  g.players[0].hand = [card(1, 'red', 'draw2'), card(2, 'red', '1')];
  g.players[1].hand = [card(3, 'blue', 'draw2'), card(4, 'red', '4')];
  g.players[2].hand = [card(5, 'green', 'draw2'), card(6, 'red', '9')];
  G.playCard(g, 'p0', 1);
  assert.equal(g.pending, 2); // p1 holds a +2, so p1 gets to choose
  assert.throws(() => G.playCard(g, 'p1', 4), /Stack another/);
  G.playCard(g, 'p1', 3);
  assert.equal(g.pending, 4);
  assert.equal(g.current, 2);
  G.drawCard(g, 'p2'); // p2 could stack but chooses to draw
  assert.equal(g.players[2].hand.length, 6);
  assert.equal(g.pending, 0);
  assert.equal(g.current, 0);
});

test('a +2 the victim cannot stack is taken automatically', () => {
  const g = rigged(3);
  g.players[0].hand = [card(1, 'red', 'draw2'), card(2, 'red', '1')];
  g.players[1].hand = [card(3, 'blue', 'draw2'), card(4, 'red', '4')];
  g.players[2].hand = [card(5, 'green', '7')];
  G.playCard(g, 'p0', 1);
  G.playCard(g, 'p1', 3);
  assert.equal(g.pending, 0);
  assert.equal(g.players[2].hand.length, 5);
  assert.equal(g.current, 0);
});

test('7 swaps hands with a chosen player and needs a target', () => {
  const g = rigged(3);
  g.discard = [card(900, 'red', '5')];
  g.players[0].hand = [card(1, 'red', '7'), card(2, 'red', '1')];
  g.players[2].hand = [card(5, 'green', '9'), card(6, 'green', '8'), card(7, 'green', '3')];
  assert.throws(() => G.playCard(g, 'p0', 1, undefined, 'p0'), /swap hands/);
  G.playCard(g, 'p0', 1, undefined, 'p2');
  assert.equal(g.players[0].hand.length, 3);
  assert.equal(g.players[2].hand.length, 1);
  assert.equal(g.current, 1);
});

test('a 7 can be placed first and the swap picked afterwards', () => {
  const g = rigged(3);
  g.discard = [card(900, 'red', '5')];
  g.players[0].hand = [card(1, 'red', '7'), card(2, 'red', '1')];
  g.players[1].hand = [card(3, 'blue', '2'), card(4, 'blue', '3'), card(5, 'blue', '4')];
  G.playCard(g, 'p0', 1);
  assert.equal(g.awaitSwap, 'p0');
  assert.equal(g.current, 0);
  assert.throws(() => G.drawCard(g, 'p0'), /swap/);
  assert.throws(() => G.chooseSwap(g, 'p1', 'p0'), /nothing to swap/);
  assert.throws(() => G.chooseSwap(g, 'p0', 'p0'), /swap hands/);
  G.chooseSwap(g, 'p0', 'p1');
  assert.equal(g.awaitSwap, null);
  assert.deepEqual(g.players.map((x) => x.hand.length), [3, 1, g.players[2].hand.length]);
  assert.deepEqual(g.lastSwap.moves, [['p0', 'p1'], ['p1', 'p0']]);
  assert.equal(g.current, 1);
});

test('0 passes every hand one seat in the direction of play', () => {
  const g = rigged(3);
  g.players[0].hand = [card(1, 'red', '0'), card(2, 'red', '1')];
  g.players[1].hand = [card(3, 'blue', '2'), card(4, 'blue', '3'), card(5, 'blue', '4')];
  g.players[2].hand = [card(6, 'green', '5')];
  G.playCard(g, 'p0', 1);
  assert.deepEqual(g.players.map((x) => x.hand.length), [1, 1, 3]);
});

test('Jump-In: identical card plays out of turn and moves the turn to you', () => {
  const g = rigged(3);
  g.players[2].hand = [card(10, 'red', '5'), card(11, 'blue', '1')];
  assert.throws(() => G.playCard(g, 'p2', 11), /identical/);
  G.playCard(g, 'p2', 10);
  assert.equal(topCardId(g), 10);
  assert.equal(g.current, 0);
});
const topCardId = (g) => g.discard[g.discard.length - 1].id;

test('paced games refuse moves until the last card has finished', () => {
  const g = rigged(3);
  g.paced = true;
  g.players[0].hand = [card(1, 'red', 'skip'), card(2, 'red', '1')];
  g.players[2].hand = [card(3, 'red', '5'), card(4, 'blue', '2')];
  G.playCard(g, 'p0', 1);
  assert.equal(g.current, 2);
  assert.throws(() => G.playCard(g, 'p2', 3), /Wait for the last card/);
  assert.throws(() => G.drawCard(g, 'p2'), /Wait for the last card/);
  g.lockUntil = Date.now() - 1; // the skip animation is over
  G.playCard(g, 'p2', 3);
  assert.equal(G.topCard(g).id, 3);
});

test('a player who leaves mid-game: cards return, turn moves on, last one left wins', () => {
  const g = G.createGame([{ id: 'p1', name: 'A' }, { id: 'p2', name: 'B' }, { id: 'p3', name: 'C' }], seeded(3));
  const total = () => g.drawPile.length + g.discard.length + g.players.reduce((s, p) => s + p.hand.length, 0);
  const before = total();
  g.current = 1; // p2's turn
  G.removePlayer(g, 'p2');
  assert.equal(total(), before);
  assert.deepEqual(g.players.map((p) => p.id), ['p1', 'p3']);
  assert.equal(g.players[g.current].id, 'p3');
  G.removePlayer(g, 'p1');
  assert.equal(g.status, 'finished');
  assert.equal(g.winner, 'p3');
});

test('leaving while a colour is still to be picked settles it', () => {
  const g = G.createGame([{ id: 'p1', name: 'A' }, { id: 'p2', name: 'B' }, { id: 'p3', name: 'C' }], seeded(4));
  g.awaitColor = 'p1';
  g.discard.push({ id: 999, color: 'wild', value: 'wild' });
  G.removePlayer(g, 'p1');
  assert.equal(g.awaitColor, null);
  assert.ok(G.COLORS.includes(g.color));
  assert.equal(g.status, 'playing');
});
