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
  assert.throws(() => G.playCard(g, 'p1', 1), /not your turn/);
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
  G.playCard(g, 'p0', 1);
  assert.equal(g.players[1].hand.length, 9);
  assert.equal(g.current, 2);
});

test('reverse acts like skip with two players', () => {
  const g = rigged(2);
  g.players[0].hand = [card(1, 'red', 'reverse'), card(2, 'red', '1')];
  G.playCard(g, 'p0', 1);
  assert.equal(g.current, 0);
});

test('wild needs a color and wild4 makes next player draw 4', () => {
  const g = rigged(3);
  g.players[0].hand = [card(1, 'wild', 'wild4'), card(2, 'red', '1')];
  assert.throws(() => G.playCard(g, 'p0', 1), /Choose a color/);
  G.playCard(g, 'p0', 1, 'blue');
  assert.equal(g.color, 'blue');
  assert.equal(g.players[1].hand.length, 11);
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

test('UNO: can be caught, or avoided by saying it', () => {
  let g = rigged();
  g.players[0].hand = [card(1, 'red', '2'), card(2, 'red', '3')];
  G.playCard(g, 'p0', 1);
  assert.equal(g.unoVulnerable, 'p0');
  G.catchUno(g, 'p1', 'p0');
  assert.equal(g.players[0].hand.length, 3);

  g = rigged();
  g.players[0].hand = [card(1, 'red', '2'), card(2, 'red', '3')];
  G.sayUno(g, 'p0');
  G.playCard(g, 'p0', 1);
  assert.equal(g.unoVulnerable, null);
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
