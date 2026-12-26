import { RESOURCES, type Inventory, type PublicState, type Resource } from "./game.ts";

export const CARD_STAGGER_MS = 65;

/** Resource-local identities keep unrelated cards mounted when a hand changes. */
export function handEntries(resources: Inventory, stacked: boolean) {
  return RESOURCES.flatMap(resource => Array.from(
    {length: stacked ? Number(resources[resource] > 0) : resources[resource]},
    (_, index) => ({resource, key: resource + "-" + index}),
  ));
}

export function changeTradeQuantity(value: Inventory, resource: Resource, delta: number, limits?: Inventory, blocked?: Inventory): Inventory {
  if (delta > 0 && blocked?.[resource]) return value;
  const max = Math.min(95, limits?.[resource] ?? 95);
  return {...value, [resource]: Math.max(0, Math.min(max, value[resource] + delta))};
}

export function tradeDraftState(game: PublicState, give: Inventory, receive: Inventory, counterId: string | null) {
  const me = game.players.find(p => p.id === game.me)!;
  const active = game.players[game.turnIndex];
  const counter = game.offers.find(o => o.id === counterId && o.from !== game.me &&
    (!o.target || o.target === game.me) && !(o.rejectedBy || []).includes(game.me));
  const stage = game.status === "playing" && game.stage === "action" && !game.mustMoveRobber &&
    !Object.keys(game.pendingDiscards || {}).length;
  const quantitiesValid = [give, receive].every(cards => RESOURCES.every(r =>
    Number.isSafeInteger(cards[r]) && cards[r] >= 0 && cards[r] <= 95));
  const total = (cards: Inventory) => RESOURCES.reduce((n, r) => n + cards[r], 0);
  const reason = counterId && !counter ? "That offer has closed" :
    !stage ? (game.mustMoveRobber ? "Finish discards and move the raider first" : "Trade after rolling") :
    game.me !== active?.id && counter?.from !== active?.id ? "Choose an open offer to counter" :
    !quantitiesValid ? "Choose between 0 and 95 of each resource" :
    RESOURCES.some(r => give[r] > me.resources[r]) ? "Not enough cards" :
    RESOURCES.some(r => give[r] && receive[r]) ? "Choose different resources" :
    !total(give) ? "Choose cards to give" : !total(receive) ? "Choose cards to receive" : "";
  return {counter, reason, canPost: !reason, tradingStage: stage};
}


/** Whether the cards chosen so far are a bank trade: one kind at its rate for one card. */
export function bankDeal(give: Inventory, receive: Inventory, rates: Record<Resource, number>, bank: Inventory) {
  const giving = RESOURCES.filter(r => give[r] > 0), getting = RESOURCES.filter(r => receive[r] > 0), [from] = giving, [to] = getting;
  if (giving.length !== 1 || getting.length !== 1 || from === to || receive[to] !== 1) return {ready: false, hint: ""} as const;
  if (give[from] !== rates[from]) return {ready: false, hint: `The bank takes ${rates[from]} for 1`} as const;
  if (bank[to] < 1) return {ready: false, hint: "The bank has run out of that"} as const;
  return {ready: true, hint: "", give: from, receive: to} as const;
}
