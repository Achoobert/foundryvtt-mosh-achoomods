/**
 * Spend Luck on a failed roll card.
 *
 * While MothershipActor.rollCheck runs we note the roll result and any stress
 * change it makes, then store both on the chat message:
 *   flags["mosh-achoomods"].luck = {
 *     actorUuid, total, target, comparison, success, critical, stressDelta, spent?,
 *   }
 * The card then offers a button that pays Luck equal to the miss, marks the
 * roll as saved, and reverses the stress change. Crit fails cannot be saved.
 */

import { MODULE_ID } from "./reputation.js";

const FLAG = "luck";
const STRESS_PATH = "system.other.stress.value";

/** actor.id -> { actor, result, stressDelta } for rolls in progress. */
const active = new Map();

/** Luck needed to turn a failed roll into a success, or null if it can't be. */
export function luckCost({ total, target, comparison }) {
  let cost;
  if (comparison === "<") cost = total - target + 1;
  else if (comparison === "<=") cost = total - target;
  else return null;
  if (total >= 90) cost = Math.max(cost, total - 89);
  return Math.max(cost, 1);
}

/** Can this roll be saved with Luck at all (ignoring how much Luck there is)? */
function canSave(data) {
  return !!data && !data.success && !data.critical && !data.spent && luckCost(data) !== null;
}

function luckOf(actor) {
  return Number(foundry.utils.getProperty(actor, "system.stats.luck.value")) || 0;
}

/** Wrap the system actor class so rolls report what they did. */
export function wrapRollCheck() {
  const proto = CONFIG.Actor.documentClass?.prototype;
  if (!proto?.rollCheck || proto.rollCheck.achooWrapped) return;

  const rollCheck = proto.rollCheck;
  proto.rollCheck = async function (...args) {
    if (this.type !== "character") return rollCheck.apply(this, args);
    const ctx = { actor: this, result: null, stressDelta: 0 };
    active.set(this.id, ctx);
    try {
      return await rollCheck.apply(this, args);
    } finally {
      if (active.get(this.id) === ctx) active.delete(this.id);
    }
  };
  proto.rollCheck.achooWrapped = true;

  const parseRollResult = proto.parseRollResult;
  proto.parseRollResult = function (...args) {
    const result = parseRollResult.apply(this, args);
    const ctx = active.get(this.id);
    const [, , , , rollTarget, comparison] = args;
    if (ctx?.actor === this && rollTarget !== null && rollTarget !== undefined) {
      ctx.result = {
        total: Number(result.total),
        target: Number(rollTarget),
        comparison,
        success: !!result.success,
        critical: !!result.critical,
      };
    }
    return result;
  };
}

/** Count stress changes made while a roll is in progress. */
export function trackStress(actor, changes) {
  const ctx = active.get(actor.id);
  if (ctx?.actor !== actor) return;
  const next = foundry.utils.getProperty(changes, STRESS_PATH);
  if (next === undefined) return;
  const prev = Number(foundry.utils.getProperty(actor, STRESS_PATH)) || 0;
  ctx.stressDelta += Number(next) - prev;
}

/** Put the roll result on the roll card as it is created. */
export function flagRollMessage(message, data) {
  const actorId = data.speaker?.actor ?? message.speaker?.actor;
  const ctx = actorId && active.get(actorId);
  if (!ctx?.result) return;
  message.updateSource({
    [`flags.${MODULE_ID}.${FLAG}`]: {
      actorUuid: ctx.actor.uuid,
      ...ctx.result,
      stressDelta: ctx.stressDelta,
    },
  });
  ctx.result = null;
}

function actorFor(data) {
  return data?.actorUuid ? fromUuidSync(data.actorUuid) : null;
}

/** Pay Luck to turn a failed roll into a success. Returns true if it worked. */
export async function spendLuck(message) {
  const data = message?.getFlag(MODULE_ID, FLAG);
  if (!data) return false;
  if (data.spent) {
    ui.notifications.warn(game.i18n.localize("ACHOO.SpendLuck.AlreadySpent"));
    return false;
  }
  if (data.critical) {
    ui.notifications.warn(game.i18n.localize("ACHOO.SpendLuck.CritFail"));
    return false;
  }
  if (!canSave(data)) return false;
  const actor = actorFor(data);
  if (!actor?.isOwner || !message.canUserModify(game.user, "update")) {
    ui.notifications.warn(game.i18n.localize("ACHOO.SpendLuck.NoPermission"));
    return false;
  }
  const cost = luckCost(data);
  const luck = luckOf(actor);
  if (luck < cost) {
    ui.notifications.warn(game.i18n.format("ACHOO.SpendLuck.NotEnough", { cost, luck }));
    return false;
  }

  const update = { "system.stats.luck.value": luck - cost };
  if (data.stressDelta) {
    const stress = actor.system.other?.stress ?? {};
    let value = (Number(stress.value) || 0) - data.stressDelta;
    if (Number.isFinite(stress.min)) value = Math.max(stress.min, value);
    if (Number.isFinite(stress.max)) value = Math.min(stress.max, value);
    update[STRESS_PATH] = value;
  }
  await actor.update(update);
  await message.setFlag(MODULE_ID, `${FLAG}.spent`, cost);
  return true;
}

/** Add the button, or the "saved" note, to a roll card. */
export function renderSpendLuck(message, html) {
  const data = message.getFlag(MODULE_ID, FLAG);
  if (!data || data.success || data.critical || luckCost(data) === null) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  const container = root?.querySelector(".rollcontainer");
  if (!container || container.querySelector(".achoo-spend-luck")) return;

  const box = document.createElement("div");
  box.className = "achoo-spend-luck";

  if (data.spent) {
    const note = document.createElement("div");
    note.className = "achoo-luck-saved";
    let text = game.i18n.format("ACHOO.SpendLuck.Saved", { cost: data.spent });
    if (data.stressDelta) text += ` ${game.i18n.localize("ACHOO.SpendLuck.StressUndone")}`;
    note.textContent = text;
    box.append(note);
    container.append(box);
    return;
  }

  const actor = actorFor(data);
  if (!actor?.isOwner) return;
  const cost = luckCost(data);
  const luck = luckOf(actor);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "achoo-spend-luck-btn";
  button.textContent = game.i18n.format("ACHOO.SpendLuck.Button", { cost });
  if (luck < cost) {
    button.disabled = true;
    button.dataset.tooltip = game.i18n.format("ACHOO.SpendLuck.NotEnough", { cost, luck });
  }
  button.addEventListener("click", async (event) => {
    event.preventDefault();
    button.disabled = true;
    if (!(await spendLuck(message))) button.disabled = false;
  });
  box.append(button);
  container.append(box);
}
