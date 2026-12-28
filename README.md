# MoSh Achoo Mods

A Foundry VTT module with small house rules for the
[MoSh (Mothership)](https://github.com/fyrebrand/foundry-mothership) system
(`mosh`). Install it next to the system and enable it in your world.

```console
https://github.com/achoobert/foundryvtt-mosh-achoomods/releases/latest/download/module.json
```

## What it does

- **Luck.** Characters get a Luck stat, shown after Credits in the sheet
  header. Edit the number by hand when you spend or gain Luck. Click the LUCK
  label to roll d100 under it, like any other stat check.
- **Spend Luck.** A failed check on a character's roll card gets a
  **Spend N Luck** button, where N is how much the roll missed by. Click it to
  pay that much Luck: the roll counts as a success and any stress gained (or
  Calm lost) from the fail is undone. Crit fails can't be saved. The button is
  greyed out when the character doesn't have enough Luck.
- New characters start with Luck 0. When the GM first loads a world with the
  module on, every existing character without Luck gets Luck 0.
- The Name field in the sheet header now takes two columns instead of three,
  so Credits and Luck share the top row.

![Luck field in the character sheet header](readme_assets/luck_on_sheet.jpg)

- **Crew reputation.** Crew items get a Reputation tab (Wages of Sin rule).
  Add a faction with **Add faction**, or drag a crew item, actor or journal entry
  onto the tab. Each value runs from -9 to +9 and starts at 0, with the
  effects table text shown under it. Each row reads
  {roll worse} [-] [value] [+] {roll better}. Use -/+ to set it by hand, or
  the dice to roll 1d10: if the roll beats the current value (ignoring the sign), it
  moves one step. Shift-click a die to move without a roll.

![Reputation tab on a crew item](readme_assets/reputation.jpg)

- **Reputation Roll macro.** The GM gets a world macro named "Reputation
  Roll" the first time the module loads. It asks for crew and faction, then
  rolls to improve or worsen and posts the result to chat.

Luck is stored at `system.stats.luck`, shaped like the system's other stats,
so the system's own roll code handles it.

Reputation is stored in item flags at `flags.mosh-achoomods.reputation`, as
`{ factions: { [id]: { name, uuid, value, sort } } }`.

## Macros and API

```js
const api = game.modules.get("mosh-achoomods").api;
api.reputationDialog(); // the Reputation Roll dialog
api.rollReputation(crewItem, factionId, +1); // { noRoll: true } to skip the d10
api.createReputationMacro(); // remake the macro if you deleted it
api.spendLuck(chatMessage); // spend Luck on a failed roll card
```

## Re-running the migration

From the console or a macro, as GM:

```js
game.modules.get("mosh-achoomods").api.migrateLuck();
```

## Tests

Quench batches (`mosh-achoomods.luck`, `mosh-achoomods.reputation`, `mosh-achoomods.spendLuck`) register when Quench is active. Run it
from the Quench panel, or headless with the Cypress harness in
`../mosh-system-tests` (it runs every batch).

## Development

```bash
cp fvtt.config.example.js fvtt.config.js   # then set userDataPath
npm run dev:sync                           # copy into Foundry's Data/modules
npm run format
```
