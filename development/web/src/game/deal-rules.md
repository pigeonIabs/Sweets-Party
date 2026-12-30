# Deal versions and replay

New tables store `dealVersion: 2`. Treat any existing table without that field as version 1. Keep the live market, slot IDs, deck order and `rngSeed` when loading. A partially selected draft still has one shuffle ahead of it when the last player confirms.

To reconstruct a historical opening from scratch, pass `previousGame.dealVersion ?? 1` after the Rush argument to `startGameInRoom`. Use the original seed, seats, room settings, stage and encounter state. To continue a table, restore its snapshot.

| Draw | Version 1 | Version 2 |
| --- | --- | --- |
| Recipe and guest decks, including returned recipes and additional packs | Remainder of the next random word divided by the number of choices | Scale the unsigned word to the number of choices and round down |
| Ordinary story opening | Independent remainder draws | Draw all eight ingredients once in shuffled order, then one independent extra if no helper appeared |
| Free play, multiplayer and later ordinary refills | Independent remainder draws | Independent scaled draws, including a full refill after an empty board |
| Boss market | Independent scaled draws | Same as version 1 |
| Helper chance, position and identity | Original sequence | Same as version 1 |
| Starting human seat | Original sequence | Same as version 1 |

Every swap and every chip use one generator step, including the last ingredient in a pool of one. Fixed story hands, forced boss signature cards and the Honeycomb helper keep their existing setup rules. A changed recipe can require a different number of slot IDs, so a new version can assign later IDs differently even with the same generator state.
