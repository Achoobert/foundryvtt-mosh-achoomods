# MoSh Achoo Mods

A Foundry VTT module with small house rules for the
[MoSh (Mothership)](https://github.com/fyrebrand/foundry-mothership) system
(`mosh`). Install it next to the system and enable it in your world.

## What it does

- **Luck.** Characters get a Luck stat, shown after Credits in the sheet
  header. Edit the number by hand when you spend or gain Luck. Click the LUCK
  label to roll d100 under it, like any other stat check.
- New characters start with Luck 0. When the GM first loads a world with the
  module on, every existing character without Luck gets Luck 0.
- The Name field in the sheet header now takes two columns instead of three,
  so Credits and Luck share the top row.

Luck is stored at `system.stats.luck`, shaped like the system's other stats,
so the system's own roll code handles it.

## Re-running the migration

From the console or a macro, as GM:

```js
game.modules.get("mosh-achoomods").api.migrateLuck();
```

## Tests

A Quench batch (`mosh-achoomods.luck`) registers when Quench is active. Run it
from the Quench panel, or headless with the Cypress harness in
`../mosh-system-tests` (it runs every batch).

## Development

```bash
cp fvtt.config.example.js fvtt.config.js   # then set userDataPath
npm run dev:sync                           # copy into Foundry's Data/modules
npm run format
```

## Todo

- Add a Wages of Sin "faction" relationship tracker, with a macro to raise and
  lower it.
