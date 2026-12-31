import { OFFER_WAIT_MS, RESOURCES, type Inventory, type PublicState, type Resource } from "./game.ts";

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
  const counter = game.offers.find(o => o.id === counterId && o.from !== game.me &&
    (!o.target || o.target === game.me));
  const stage = game.status === "playing" && game.stage === "action" && !game.mustMoveRobber &&
    !Object.keys(game.pendingDiscards || {}).length;
  const quantitiesValid = [give, receive].every(cards => RESOURCES.every(r =>
    Number.isSafeInteger(cards[r]) && cards[r] >= 0 && cards[r] <= 95));
  const total = (cards: Inventory) => RESOURCES.reduce((n, r) => n + cards[r], 0);
  const reason = counterId && !counter ? "That offer has closed" :
    !stage ? (game.mustMoveRobber ? "Finish discards and move the raider first" : "Trade after rolling") :
    !quantitiesValid ? "Choose between 0 and 95 of each resource" :
    RESOURCES.some(r => give[r] > me.resources[r]) ? "Not enough cards" :
    RESOURCES.some(r => give[r] && receive[r]) ? "Choose different resources" :
    !total(give) ? "Choose cards to give" : !total(receive) ? "Choose cards to receive" : "";
  return {counter, reason, canPost: !reason, tradingStage: stage};
}


/** What the bank would say to the cards chosen so far: full sets of any kinds, for that many cards of any others. */
export function bankDeal(give: Inventory, receive: Inventory, rates: Record<Resource, number>, bank: Inventory) {
  const giving = RESOURCES.filter(r => give[r] > 0), wanted = RESOURCES.reduce((n, r) => n + receive[r], 0);
  const earned = RESOURCES.reduce((n, r) => n + Math.floor(give[r] / rates[r]), 0);
  const uneven = giving.find(r => give[r] % rates[r]) || null, soldOut = RESOURCES.find(r => receive[r] > bank[r]) || null;
  const ready = giving.length > 0 && !uneven && !soldOut && earned === wanted && !giving.some(r => receive[r]);
  return { ready, earned, wanted, uneven, soldOut };
}

/** What others have said since the reader last had the chat open. `known` remembers every line already met, so clocks and trimmed logs don't matter. */
export function newMessages(known: Set<string>, log: PublicState["log"], me: string) {
  let count = 0;
  for (const item of log) if (!known.has(item.id)) { known.add(item.id); if (item.kind === "chat" && item.playerId !== me) count++; }
  return count;
}

type Offer = PublicState["offers"][number];
/** Whoever an offer is waiting on. Players who are away are not expected to answer. */
export const askedFor = (game: PublicState, offer: Offer) =>
  game.players.filter(p => p.id !== offer.from && (!p.away || p.id === game.me) && (!offer.target || p.id === offer.target));
/** What an offer means to the reader. It decides which colour and mark it carries while it is folded away. */
export function offerRole(game: PublicState, offer: Offer): "mine" | "taken" | "ask" | "short" | "yes" | "no" | "look" {
  const me = game.players.find(p => p.id === game.me);
  if (offer.from === game.me) return offer.acceptedBy?.length ? "taken" : "mine";
  if (!me || offer.target && offer.target !== game.me) return "look";
  if (offer.acceptedBy?.includes(game.me)) return "yes";
  if (offer.rejectedBy?.includes(game.me)) return "no";
  return RESOURCES.some(r => me.resources[r] < offer.receive[r]) ? "short" : "ask";
}
/**
 * One offer at a time is open and the rest are folded, so a full table never buries the island.
 * An offer opens by itself only when the reader can act on it and is not reading another one.
 */
export function nextOpenOffer(before: Offer[], game: PublicState, open: string | null, writing = false): string | null {
  const current = game.offers.find(o => o.id === open), choosing = game.players[game.turnIndex]?.id === game.me;
  const refused = (o: Offer) => { const asked = askedFor(game, o); return asked.length > 0 && asked.every(p => o.rejectedBy?.includes(p.id)); };
  if (current && !(current.from === game.me && refused(current))) return current.id;
  const fresh = game.offers.filter(o => {
    const old = before.find(other => other.id === o.id), role = offerRole(game, o);
    if (o.from === game.me) return choosing && (old ? (o.acceptedBy?.length || 0) > (old.acceptedBy?.length || 0) : !refused(o));
    return role === "ask" && !old && !writing;
  });
  return (fresh.find(o => o.from === game.me) || fresh[0])?.id || null;
}
/** Seconds left before the reader may make another offer. `skew` is how far this device's clock is ahead of the host's. */
export function offerWait(game: PublicState, skew = 0, now = Date.now()) {
  const last = game.players.find(p => p.id === game.me)?.offeredAt;
  return last ? Math.max(0, Math.min(OFFER_WAIT_MS, last + skew + OFFER_WAIT_MS - now)) / 1000 : 0;
}
