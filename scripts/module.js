/**
 * Luck lives at actor.system.stats.luck, shaped like the system's other stats,
 * so MothershipActor.rollCheck can roll d100 under it with no system changes.
 */

const MODULE_ID = "mosh-achoomods";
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
}

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "setupVersion", {
    scope: "world",
    config: false,
    type: Number,
    default: 0,
  });
  game.modules.get(MODULE_ID).api = { migrateLuck };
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

Hooks.on("renderMothershipActorSheet", injectLuckField);

Hooks.on("quenchReady", registerQuenchTests);

Hooks.once("ready", async () => {
  if (game.system.id !== SYSTEM_ID) {
    ui.notifications.error(game.i18n.localize("ACHOO.WrongSystem"));
    return;
  }
  if (!game.user.isGM) return;
  if (game.settings.get(MODULE_ID, "setupVersion") >= SETUP_VERSION) return;
  await migrateLuck();
});
