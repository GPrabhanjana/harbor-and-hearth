import assert from "node:assert/strict";
import { applyAction, createBoard, createPlayer, createRoom, legalRoadEdges, publicState, RESOURCES, startGame, validateSettings } from "../lib/game.ts";

for (const [size, count] of [["compact", 19], ["standard", 24], ["expanded",30], ["large",37], ["vast",44], ["grand", 52]] as const) {
  const board = createBoard(size, "test-seed");
  assert.equal(board.tiles.length, count, `${size} tile count`);
  assert.equal(new Set(board.vertices.map(v => v.id)).size, board.vertices.length, `${size} vertices are unique`);
  assert.equal(new Set(board.edges.map(e => e.id)).size, board.edges.length, `${size} edges are unique`);
  assert.ok(board.tiles.every(t => t.vertices.length === 6), `${size} tiles are hexes`);
  const reds = board.tiles.filter(t => t.number === 6 || t.number === 8);
  assert.ok(!reds.some((a, i) => reds.slice(i + 1).some(b => Math.max(Math.abs(a.q-b.q), Math.abs(a.r-b.r), Math.abs((a.q+a.r)-(b.q+b.r))) === 1)), `${size} balanced map separates red numbers`);
}

const roadGuard = createRoom("GUARD1", "Owner", "p1", "secret-1", validateSettings({ maxPlayers: 2, mapSize: "standard", mapStyle: "balanced" }));
roadGuard.players.push(createPlayer("p2", "secret-2", "Guest", 1));
roadGuard.board = createBoard("standard", "road-guard");
roadGuard.status = "playing"; roadGuard.stage = "action"; roadGuard.turnIndex = 0;
roadGuard.players[0].resources = { lumber: 5, brick: 5, grain: 5, wool: 5, ore: 5 };
const blockedVertex = roadGuard.board.vertices.find(v => v.edges.length === 3)!;
roadGuard.roads = [{ edge: blockedVertex.edges[0], owner: "p1" }];
roadGuard.buildings = [{ vertex: blockedVertex.id, owner: "p2", kind: "settlement" }];
assert.ok(!legalRoadEdges(roadGuard, "p1").includes(blockedVertex.edges[1]), "opponent settlement blocks a road continuing through its vertex");
assert.throws(() => applyAction(structuredClone(roadGuard), "p1", "buildRoad", { edge: blockedVertex.edges[1] }), /connect/i, "server rejects a road through an opponent settlement");

let game = createRoom("TEST42", "Owner", "p1", "secret-1", validateSettings({ maxPlayers: 4, mapSize: "standard", variant: "classic" }));
game.players.push(createPlayer("p2", "secret-2", "Guest", 1));
assert.throws(() => startGame(structuredClone(game), "p2"), /owner/i, "guests cannot start games");
startGame(game, "p1");
assert.equal(game.setupOrder.length, 4, "snake setup contains two turns per player");
assert.equal(game.setupOrder[0], game.setupOrder[3], "snake order reverses");

function makeLegal(type: "buildSettlement" | "buildRoad") {
  const actor = game.players[game.turnIndex].id;
  const ids = type === "buildSettlement" ? game.board!.vertices.map(v => v.id) : game.board!.edges.map(e => e.id);
  for (const id of ids) {
    const copy = structuredClone(game);
    try { applyAction(copy, actor, type, type === "buildSettlement" ? { vertex: id } : { edge: id }); game = copy; return; } catch {}
  }
  throw new Error(`No legal ${type} found`);
}
while (game.stage === "setup") { makeLegal("buildSettlement"); makeLegal("buildRoad"); }
assert.equal(game.stage, "roll", "founding round reaches roll phase");
assert.equal(game.buildings.length, 4, "each player founded twice");
assert.equal(game.roads.length, 4, "each founding settlement has a road");
assert.throws(() => applyAction(structuredClone(game), game.players[(game.turnIndex + 1) % 2].id, "roll", {}), /not your turn/i, "out-of-turn roll rejected");
assert.throws(() => applyAction(structuredClone(game), game.players[game.turnIndex].id, "endTurn", {}), /roll/i, "cannot end before rolling");

game.players[0].resources = { lumber: 2, brick: 1, grain: 3, wool: 4, ore: 5 };
game.players[0].devCards = ["knight", "monopoly"];
const view = publicState(game, "p2", 7);
const hidden = view.players.find(p => p.id === "p1")!;
assert.equal(hidden.resourceCount, 15, "opponents see the right card count");
assert.equal(RESOURCES.reduce((n, r) => n + hidden.resources[r], 0), 0, "opponent resource types stay hidden");
assert.equal(hidden.devCards.length, 0, "opponent progress identities stay hidden");
assert.ok(view.devDeck.every(c => c === "hidden"), "progress deck order stays hidden");

for (const shape of ["classic", "lagoon", "crescent"] as const) {
  const shaped = createBoard("standard", "shape-test", "balanced", shape);
  assert.equal(shaped.tiles.length, 24, `${shape} preserves selected map size`);
}

const tradeGame = createRoom("TRADE1", "Active", "p1", "secret-1", validateSettings({ maxPlayers: 2 }));
tradeGame.players.push(createPlayer("p2", "secret-2", "Responder", 1));
tradeGame.board = createBoard("standard", "trade-board");
tradeGame.status = "playing"; tradeGame.stage = "action"; tradeGame.turnIndex = 0;
tradeGame.players[0].resources = { lumber: 3, brick: 3, grain: 3, wool: 3, ore: 3 };
tradeGame.players[1].resources = { lumber: 3, brick: 3, grain: 3, wool: 3, ore: 3 };
assert.throws(() => applyAction(structuredClone(tradeGame), "p1", "offerTrade", { give:{lumber:1}, receive:{lumber:1} }), /invalid/i, "same resource cannot appear on both sides");
applyAction(tradeGame, "p1", "offerTrade", { give:{lumber:1}, receive:{brick:1} });
applyAction(tradeGame, "p2", "offerTrade", { target:"p1", give:{brick:2}, receive:{lumber:1} });
const counter = tradeGame.offers.find(o => o.from === "p2")!;
assert.equal(counter.target, "p1", "out-of-turn responder can address a counteroffer to active player");
applyAction(tradeGame, "p1", "acceptTrade", { offer:counter.id });
assert.equal(tradeGame.players[0].resources.brick, 5, "active player receives the counteroffer cards");
assert.equal(tradeGame.players[1].resources.lumber, 4, "countering player receives requested cards");

const portGame = structuredClone(tradeGame);
portGame.offers = []; portGame.players[0].resources = { lumber:3, brick:0, grain:0, wool:0, ore:0 };
const anyPort = portGame.board!.ports.find(port => port.kind === "any")!;
portGame.roads = [{edge:anyPort.edge,owner:"p1"}];
assert.throws(() => applyAction(portGame, "p1", "bankTrade", {give:"lumber",receive:"brick"}), /unavailable/i, "a road alone does not unlock a harbor");
const portEdge = portGame.board!.edges.find(e => e.id === anyPort.edge)!;
portGame.buildings = [{vertex:portEdge.a,owner:"p1",kind:"settlement"}];
applyAction(portGame, "p1", "bankTrade", {give:"lumber",receive:"brick"});
assert.equal(portGame.players[0].resources.brick, 1, "a building on a harbor endpoint unlocks its rate");

console.log("Adversarial game checks passed: map topology and shapes, placement guards, ownership, counteroffers, harbor access, turn guards, and hidden information.");
