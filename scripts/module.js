/**
 * Luck lives at actor.system.stats.luck, shaped like the system's other stats,
 * so MothershipActor.rollCheck can roll d100 under it with no system changes.
 */

import {
  MODULE_ID,
  addFaction,
  clampReputationUpdate,
  createReputationMacro,
  getReputation,
  injectReputationTab,
  levelKey,
  removeFaction,
  reputationDialog,
  rollReputation,
  setReputation,
} from "./reputation.js";
import {
  flagRollMessage,
  luckCost,
  renderSpendLuck,
  spendLuck,
  trackStress,
  wrapRollCheck,
} from "./spend-luck.js";

const SYSTEM_ID = "mosh";
/** Bump when the migration changes, so worlds run it again. */
const SETUP_VERSION = 1;
const LUCK_IMG_SYSTEM = "systems/mosh/images/icons/ui/attributes/luck.png";
const LUCK_IMG = `modules/${MODULE_ID}/styles/shamrock.svg`;

function defaultLuck() {
  return {
    value: 0,
    mod: 0,
    min: 0,
    max: 99,
    label: game.i18n.localize("ACHOO.Luck"),
    rollLabel: game.i18n.localize("ACHOO.LuckCheck"),
  };
}

function hasLuck(actor) {
  return foundry.utils.getProperty(actor, "system.stats.luck") !== undefined;
}

/** Give every character that lacks Luck the default. GM only. */
async function migrateLuck({ notify = true } = {}) {
  if (!game.user.isGM) return 0;
  const updates = game.actors
    .filter((a) => a.type === "character" && !hasLuck(a))
    .map((a) => ({ _id: a.id, "system.stats.luck": defaultLuck() }));
  if (updates.length) await Actor.updateDocuments(updates);
  await game.settings.set(MODULE_ID, "setupVersion", SETUP_VERSION);
  if (notify && updates.length) {
    ui.notifications.info(game.i18n.format("ACHOO.LuckMigrated", { count: updates.length }));
  }
  return updates.length;
}

/** Add the LUCK field after CREDITS in the character sheet header. */
function injectLuckField(sheet, html) {
  const actor = sheet.actor;
  if (actor?.type !== "character" || !hasLuck(actor)) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root || root.querySelector('input[name="system.stats.luck.value"]')) return;

  const creditsInput = root.querySelector('input[name="system.credits.value"]');
  const creditsBlock = creditsInput?.closest(".headerinputfield")?.parentElement;
  if (!creditsBlock) return;

  const block = document.createElement("div");
  block.className = "achoo-luck";
  const label = document.createElement("div");
  label.className = "headerinputtext rollable achoo-luck-roll";
  label.textContent = game.i18n.localize("ACHOO.Luck");
  const field = document.createElement("div");
  field.className = "headerinputfield charname";
  const input = document.createElement("input");
  input.name = "system.stats.luck.value";
  input.className = "noborder";
  input.type = "text";
  input.dataset.dtype = "Number";
  input.value = actor.system.stats.luck.value ?? 0;
  if (!sheet.isEditable) input.disabled = true;
  field.append(input);
  block.append(label, field);
  creditsBlock.after(block);

  label.addEventListener("click", (event) => {
    event.preventDefault();
    actor.rollCheck(null, "low", "luck", null, null, null);
  });
}

function registerQuenchTests(quench) {
  quench.registerBatch(
    `${MODULE_ID}.luck`,
    (context) => {
      const { describe, it, assert, after } = context;
      describe("Luck", function () {
        const created = [];
        after(async () => {
          for (const actor of created) {
            await actor.sheet?.close();
            await actor.delete();
          }
        });

        async function makeCharacter() {
          const actor = await Actor.create({ name: "Achoo Luck Test", type: "character" });
          created.push(actor);
          return actor;
        }

        it("gives new characters Luck 0", async function () {
          const actor = await makeCharacter();
          assert.equal(actor.system.stats.luck.value, 0);
          assert.equal(actor.system.stats.luck.label, game.i18n.localize("ACHOO.Luck"));
        });

        it("keeps Luck after an update", async function () {
          const actor = await makeCharacter();
          await actor.update({ "system.stats.luck.value": 42 });
          assert.equal(actor.system.stats.luck.value, 42);
        });

        it("shows a Luck field after Credits on the sheet", async function () {
          const actor = await makeCharacter();
          await actor.sheet.render(true);
          await new Promise((resolve) => setTimeout(resolve, 500));
          const root = actor.sheet.element?.[0] ?? actor.sheet.element;
          const input = root.querySelector('input[name="system.stats.luck.value"]');
          assert.ok(input, "luck input exists");
          const block = input.closest(".achoo-luck");
          const credits = block.previousElementSibling?.querySelector(
            'input[name="system.credits.value"]',
          );
          assert.ok(credits, "luck block sits right after credits");
          await actor.sheet.close();
        });

        it("rolls a Luck check into chat", async function () {
          const actor = await makeCharacter();
          await actor.update({ "system.stats.luck.value": 40 });
          const before = game.messages.size;
          // A skill skips the skill-pick dialog that character rolls open.
          await actor.rollCheck("1d100", "low", "luck", "Quench", 0, null);
          assert.isAbove(game.messages.size, before, "a chat message was made");
          const message = game.messages.contents.at(-1);
          assert.include(message.content, LUCK_IMG, "chat card uses the shamrock icon");
          assert.notInclude(message.content, LUCK_IMG_SYSTEM, "no broken luck.png link");
          await message.delete();
        });
      });
    },
    { displayName: "MoSh Achoo Mods: Luck" },
  );

  quench.registerBatch(
    `${MODULE_ID}.reputation`,
    (context) => {
      const { describe, it, assert, after } = context;
      describe("Crew reputation", function () {
        const created = [];
        after(async () => {
          for (const doc of created) {
            await doc.sheet?.close();
            await doc.delete();
          }
        });

        async function makeCrew(name = "Achoo Rep Test") {
          const item = await Item.create({ name, type: "crew" });
          created.push(item);
          return item;
        }

        const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const rootOf = (app) => app.element?.[0] ?? app.element;

        it("starts with no factions", async function () {
          const crew = await makeCrew();
          assert.deepEqual(getReputation(crew).factions, {});
        });

        it("adds, clamps and removes factions", async function () {
          const crew = await makeCrew();
          const id = await addFaction(crew, { name: "Red Hand" });
          assert.equal(getReputation(crew).factions[id].value, 0);
          await setReputation(crew, id, 15);
          assert.equal(getReputation(crew).factions[id].value, 9);
          await crew.update({ [`flags.${MODULE_ID}.reputation.factions.${id}.value`]: -20 });
          assert.equal(getReputation(crew).factions[id].value, -9);
          await removeFaction(crew, id);
          assert.notProperty(getReputation(crew).factions, id);
        });

        it("refuses the same linked faction twice", async function () {
          const crew = await makeCrew();
          const other = await makeCrew("Achoo Rep Other");
          assert.ok(await addFaction(crew, { name: other.name, uuid: other.uuid }));
          assert.isNull(await addFaction(crew, { name: other.name, uuid: other.uuid }));
          assert.lengthOf(Object.keys(getReputation(crew).factions), 1);
        });

        it("maps values to the effects table", function () {
          assert.equal(levelKey(-9), "ACHOO.Rep.LevelM9");
          assert.equal(levelKey(-7), "ACHOO.Rep.LevelM7");
          assert.equal(levelKey(-4), "ACHOO.Rep.LevelM4");
          assert.equal(levelKey(-1), "ACHOO.Rep.LevelM1");
          assert.equal(levelKey(0), "ACHOO.Rep.Level0");
          assert.equal(levelKey(3), "ACHOO.Rep.LevelP1");
          assert.equal(levelKey(6), "ACHOO.Rep.LevelP4");
          assert.equal(levelKey(8), "ACHOO.Rep.LevelP7");
          assert.equal(levelKey(9), "ACHOO.Rep.LevelP9");
        });

        it("always moves off 0 on a roll", async function () {
          const crew = await makeCrew();
          const id = await addFaction(crew, { name: "Snakes" });
          const before = game.messages.size;
          const result = await rollReputation(crew, id, -1);
          assert.isTrue(result.moved);
          assert.equal(getReputation(crew).factions[id].value, -1);
          assert.isAbove(game.messages.size, before, "a chat message was made");
          await game.messages.contents.at(-1).delete();
        });

        it("moves only when the d10 beats the current value", async function () {
          const crew = await makeCrew();
          const id = await addFaction(crew, { name: "Guards" });
          await setReputation(crew, id, 4);
          const result = await rollReputation(crew, id, 1);
          assert.equal(result.moved, result.roll > 4);
          assert.equal(getReputation(crew).factions[id].value, result.moved ? 5 : 4);
          await game.messages.contents.at(-1).delete();
        });

        it("shifts without a roll and stops at the ends", async function () {
          const crew = await makeCrew();
          const id = await addFaction(crew, { name: "Wardens" });
          await setReputation(crew, id, 9);
          const result = await rollReputation(crew, id, 1, { noRoll: true });
          assert.isNull(result.roll);
          assert.equal(getReputation(crew).factions[id].value, 9);
          await rollReputation(crew, id, -1, { noRoll: true });
          assert.equal(getReputation(crew).factions[id].value, 8);
          await game.messages.contents.at(-1).delete();
          await game.messages.contents.at(-1).delete();
        });

        it("shows a Reputation tab that survives a re-render", async function () {
          const crew = await makeCrew();
          const id = await addFaction(crew, { name: "Snakes" });
          await crew.sheet.render(true);
          await sleep(500);
          let root = rootOf(crew.sheet);
          const link = root.querySelector('.sheet-tabs [data-tab="reputation"]');
          assert.ok(link, "tab link exists");
          link.click();
          const rows = root.querySelectorAll(".achoo-rep-row");
          assert.lengthOf(rows, 1, "one row per faction, no default rows");
          assert.isTrue(root.querySelector(".achoo-rep-tab").classList.contains("active"));
          const order = [...rows[0].querySelectorAll(".achoo-rep-controls > *")].map((n) =>
            n.dataset.action === "roll" ? `roll${n.dataset.dir}` : (n.dataset.action ?? "value"),
          );
          assert.deepEqual(order, ["roll-1", "step", "value", "step", "roll1", "remove"]);
          await setReputation(crew, id, 2);
          await sleep(500);
          root = rootOf(crew.sheet);
          assert.isTrue(root.querySelector(".achoo-rep-tab").classList.contains("active"));
          assert.equal(root.querySelector(".achoo-rep-value").value, "2");
          await crew.sheet.close();
        });

        it("makes one Reputation Roll macro", async function () {
          const a = await createReputationMacro();
          const b = await createReputationMacro();
          assert.ok(a);
          assert.equal(a.id, b.id);
          assert.include(a.command, "reputationDialog");
        });
      });
    },
    { displayName: "MoSh Achoo Mods: Reputation" },
  );

  quench.registerBatch(
    `${MODULE_ID}.spendLuck`,
    (context) => {
      const { describe, it, assert, after } = context;
      describe("Spend Luck", function () {
        const created = [];
        after(async () => {
          for (const doc of created) await doc.delete();
        });

        const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

        async function makeCharacter({ luck = 20, stress = 5 } = {}) {
          const actor = await Actor.create({ name: "Achoo Spend Luck Test", type: "character" });
          created.push(actor);
          await actor.update({
            "system.stats.luck.value": luck,
            "system.other.stress.value": stress,
          });
          return actor;
        }

        async function makeCard(actor, luck = {}) {
          const message = await ChatMessage.create({
            content: '<div class="mosh"><div class="rollcontainer">Quench card</div></div>',
            speaker: { actor: actor.id, alias: actor.name },
            flags: {
              [MODULE_ID]: {
                luck: {
                  actorUuid: actor.uuid,
                  total: 55,
                  target: 40,
                  comparison: "<",
                  success: false,
                  critical: false,
                  stressDelta: 1,
                  ...luck,
                },
              },
            },
          });
          created.push(message);
          return message;
        }

        const cardRoot = (message) =>
          document.querySelector(`#chat-log [data-message-id="${message.id}"]`);

        it("prices a save at the amount missed by", function () {
          assert.equal(luckCost({ total: 55, target: 40, comparison: "<" }), 16);
          assert.equal(luckCost({ total: 55, target: 40, comparison: "<=" }), 15);
          assert.equal(luckCost({ total: 95, target: 99, comparison: "<" }), 6);
          assert.isNull(luckCost({ total: 5, target: 40, comparison: ">" }));
        });

        it("flags a failed roll card with the result and stress change", async function () {
          const actor = await makeCharacter({ luck: 0, stress: 5 });
          await actor.update({ "system.stats.sanity.value": 0, "system.stats.sanity.mod": 0 });
          const before = game.messages.size;
          await actor.rollCheck("1d100", "low", "sanity", "Quench", 0, null);
          assert.isAbove(game.messages.size, before, "a chat message was made");
          await sleep(300); // the system does not await its stress update
          const message = game.messages.contents.at(-1);
          created.push(message);
          const data = message.getFlag(MODULE_ID, "luck");
          assert.ok(data, "card has the luck flag");
          assert.isFalse(data.success);
          assert.equal(data.target, 0);
          assert.equal(data.actorUuid, actor.uuid);
          const expected = game.settings.get("mosh", "autoStress")
            ? actor.system.other.stress.value - 5
            : 0;
          assert.equal(data.stressDelta, expected);
        });

        it("spends Luck, undoes stress and marks the card saved", async function () {
          const actor = await makeCharacter({ luck: 20, stress: 5 });
          const message = await makeCard(actor);
          await sleep(300);
          assert.ok(cardRoot(message)?.querySelector(".achoo-spend-luck-btn"), "button shows");
          assert.isTrue(await spendLuck(message));
          assert.equal(actor.system.stats.luck.value, 4);
          assert.equal(actor.system.other.stress.value, 4);
          assert.equal(message.getFlag(MODULE_ID, "luck").spent, 16);
          await sleep(300);
          const root = cardRoot(message);
          assert.notOk(root?.querySelector(".achoo-spend-luck-btn"), "button gone");
          assert.ok(root?.querySelector(".achoo-luck-saved"), "saved note shows");
          assert.isFalse(await spendLuck(message), "cannot spend twice");
          assert.equal(actor.system.stats.luck.value, 4);
        });

        it("refuses crit fails and short Luck", async function () {
          const actor = await makeCharacter({ luck: 10, stress: 5 });
          const crit = await makeCard(actor, { total: 55, critical: true });
          assert.isFalse(await spendLuck(crit));
          const short = await makeCard(actor);
          assert.isFalse(await spendLuck(short));
          assert.equal(actor.system.stats.luck.value, 10);
          assert.equal(actor.system.other.stress.value, 5);
          await sleep(300);
          assert.notOk(cardRoot(crit)?.querySelector(".achoo-spend-luck"), "no button on crit");
          assert.isTrue(cardRoot(short)?.querySelector(".achoo-spend-luck-btn")?.disabled);
        });
      });
    },
    { displayName: "MoSh Achoo Mods: Spend Luck" },
  );
}

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "setupVersion", {
    scope: "world",
    config: false,
    type: Number,
    default: 0,
  });
  game.settings.register(MODULE_ID, "reputationMacroMade", {
    scope: "world",
    config: false,
    type: Boolean,
    default: false,
  });
  game.modules.get(MODULE_ID).api = {
    migrateLuck,
    reputationDialog,
    rollReputation,
    addFaction,
    removeFaction,
    setReputation,
    getReputation,
    createReputationMacro,
    spendLuck,
  };
});

Hooks.once("setup", () => {
  if (game.system.id === SYSTEM_ID) wrapRollCheck();
});

Hooks.on("preCreateActor", (actor, data) => {
  if (game.system.id !== SYSTEM_ID || actor.type !== "character") return;
  if (foundry.utils.getProperty(data, "system.stats.luck")) return;
  actor.updateSource({ "system.stats.luck": defaultLuck() });
});

/** The system builds the stat icon path from the stat key, and it has no luck.png. */
Hooks.on("preCreateChatMessage", (message, data) => {
  const content = data.content ?? message.content;
  if (!content?.includes(LUCK_IMG_SYSTEM)) return;
  message.updateSource({ content: content.replaceAll(LUCK_IMG_SYSTEM, LUCK_IMG) });
});

Hooks.on("preCreateChatMessage", flagRollMessage);
Hooks.on("preUpdateActor", trackStress);
Hooks.on("renderChatMessageHTML", renderSpendLuck);

Hooks.on("renderMothershipActorSheet", injectLuckField);
Hooks.on("renderMothershipItemSheet", injectReputationTab);
Hooks.on("preUpdateItem", clampReputationUpdate);

Hooks.on("quenchReady", registerQuenchTests);

Hooks.once("ready", async () => {
  if (game.system.id !== SYSTEM_ID) {
    ui.notifications.error(game.i18n.localize("ACHOO.WrongSystem"));
    return;
  }
  if (!game.user.isGM) return;
  if (!game.settings.get(MODULE_ID, "reputationMacroMade")) {
    await createReputationMacro();
    await game.settings.set(MODULE_ID, "reputationMacroMade", true);
  }
  if (game.settings.get(MODULE_ID, "setupVersion") >= SETUP_VERSION) return;
  await migrateLuck();
});
