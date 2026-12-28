import type { GameSnapshot, GuestCard } from "./types";

// Keep face-up choices first and set aside repeats for this turn only.
// Both the blind draw and the visible offers then contain legal picks.
export function dealGuestChoices(game: GameSnapshot) {
  const pack = [...game.openGuests, ...game.guestDeck];
  for (const { guest, position } of game.heldGuests ?? []) {
    // Preserve the shuffled order without displacing visible choices.
    pack.splice(Math.max(game.openGuests.length, position), 0, guest);
  }
  const owned = new Set(game.players[game.currentPlayerIndex].guests.map(guest => guest.id));
  const reserved = new Set<string>();

  // Near the end of a refill, protect another player's last eligible
  // guests if they need every one of them to finish this pack.
  const turns = game.partyQueue.slice(game.partyCursor + 1, game.partyCursor + pack.length);
  for (const seat of new Set(turns)) {
    if (seat === game.currentPlayerIndex) continue;
    const invited = new Set(game.players[seat].guests.map(guest => guest.id));
    const eligible = pack.filter(guest => !invited.has(guest.id));
    if (eligible.length <= turns.filter(index => index === seat).length) {
      for (const guest of eligible) reserved.add(guest.id);
    }
  }

  // A legacy draft can already be short of eligible cards. In that case
  // keep the current invitation playable without allowing a repeat.
  if (pack.every(guest => owned.has(guest.id) || reserved.has(guest.id))) reserved.clear();
  const available: GuestCard[] = [];
  const held: NonNullable<GameSnapshot["heldGuests"]> = [];
  for (const [position, guest] of pack.entries()) {
    if (owned.has(guest.id) || reserved.has(guest.id)) held.push({ guest, position });
    else available.push(guest);
  }
  game.openGuests = available.splice(0, 3);
  game.guestDeck = available;
  if (held.length) game.heldGuests = held;
  else delete game.heldGuests;
}
