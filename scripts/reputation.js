/**
 * Faction reputation for MoSh "crew" items (Wages of Sin house rule).
 *
 * Data lives in item flags, so the system's template needs no change:
 *   flags["mosh-achoomods"].reputation = {
 *     factions: { [id]: { name, uuid, value, sort } },
 *   }
 * Every value runs from -9 to +9 and starts at 0.
 */

export const MODULE_ID = "mosh-achoomods";
export const REP_MIN = -9;
export const REP_MAX = 9;
const TAB = "reputation";
const FLAG = "reputation";
const MACRO_FLAG = "reputationMacro";

/** Item types that hold a reputation tab, and drops we accept as factions. */
const CREW_TYPE = "crew";

export function clampRep(value) {
  const n = Math.round(Number(value) || 0);
  return Math.min(REP_MAX, Math.max(REP_MIN, n));
}

/** Lang key for the reputation effects table row that covers this value. */
export function levelKey(value) {
  const v = clampRep(value);
  if (v <= -9) return "ACHOO.Rep.LevelM9";
  if (v <= -7) return "ACHOO.Rep.LevelM7";
  if (v <= -4) return "ACHOO.Rep.LevelM4";
  if (v <= -1) return "ACHOO.Rep.LevelM1";
  if (v === 0) return "ACHOO.Rep.Level0";
  if (v <= 3) return "ACHOO.Rep.LevelP1";
  if (v <= 6) return "ACHOO.Rep.LevelP4";
  if (v <= 8) return "ACHOO.Rep.LevelP7";
  return "ACHOO.Rep.LevelP9";
}

function signed(value) {
  return value > 0 ? `+${value}` : String(value);
}

export function getReputation(item) {
  const rep = item.getFlag(MODULE_ID, FLAG) ?? {};
  return { factions: rep.factions ?? {} };
}

/** Factions sorted for display, as [{ id, name, uuid, value }]. */
export function listFactions(item) {
  const { factions } = getReputation(item);
  return Object.entries(factions)
    .map(([id, f]) => ({
      id,
      name: f.name ?? "",
      uuid: f.uuid ?? "",
      value: clampRep(f.value),
      sort: f.sort ?? 0,
    }))
    .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
}

function valuePath(key) {
  return `flags.${MODULE_ID}.${FLAG}.factions.${key}.value`;
}

function keyName(item, key) {
  return getReputation(item).factions[key]?.name || game.i18n.localize("ACHOO.Rep.Unnamed");
}

export async function addFaction(item, { name = "", uuid = "" } = {}) {
  const factions = listFactions(item);
  if (uuid && factions.some((f) => f.uuid === uuid)) {
    ui.notifications.warn(game.i18n.format("ACHOO.Rep.AlreadyTracked", { name }));
    return null;
  }
  const id = foundry.utils.randomID();
  const sort = factions.reduce((max, f) => Math.max(max, f.sort), 0) + 1;
  await item.update({
    [`flags.${MODULE_ID}.${FLAG}.factions.${id}`]: { name, uuid, value: 0, sort },
  });
  return id;
}

export async function removeFaction(item, id) {
  const base = `flags.${MODULE_ID}.${FLAG}.factions`;
  // v14 has a deletion operator; v13 only knows the "-=" key.
  if (globalThis._del) return item.update({ [`${base}.${id}`]: globalThis._del });
  return item.update({ [`${base}.-=${id}`]: null });
}

export async function setReputation(item, key, value) {
  return item.update({ [valuePath(key)]: clampRep(value) });
}

/**
 * The Wages of Sin reputation roll. Roll 1d10; if it beats the current value
 * (ignoring sign), move one step in `direction` (+1 better, -1 worse).
 * With `noRoll`, move without rolling (for acts like being outed as an informant).
 */
export async function rollReputation(item, key, direction, { noRoll = false } = {}) {
  const dir = Math.sign(direction) || 1;
  const rep = getReputation(item);
  if (!rep.factions[key]) throw new Error(`No faction ${key} on ${item.name}`);
  const current = clampRep(rep.factions[key].value);

  let roll = null;
  let moved = true;
  if (!noRoll) {
    roll = await new Roll("1d10").evaluate();
    moved = roll.total > Math.abs(current);
  }
  const next = moved ? clampRep(current + dir) : current;
  if (next !== current) await setReputation(item, key, next);

  const i18n = game.i18n;
  const lines = [
    `<strong>${i18n.format("ACHOO.Rep.RollTitle", { crew: item.name, faction: keyName(item, key) })}</strong>`,
    i18n.localize(dir > 0 ? "ACHOO.Rep.TryImprove" : "ACHOO.Rep.TryWorsen"),
  ];
  if (roll) lines.push(i18n.format("ACHOO.Rep.NeedOver", { target: Math.abs(current) }));
  if (noRoll) lines.push(i18n.localize("ACHOO.Rep.NoRollNote"));
  lines.push(
    next === current
      ? i18n.format("ACHOO.Rep.NoChange", { value: signed(current) })
      : i18n.format("ACHOO.Rep.Changed", { from: signed(current), to: signed(next) }),
  );
  lines.push(`<em>${i18n.localize(levelKey(next))}</em>`);
  const flavor = `<div class="achoo-rep-chat">${lines.map((l) => `<p>${l}</p>`).join("")}</div>`;

  const speaker = ChatMessage.getSpeaker();
  if (roll) await roll.toMessage({ speaker, flavor });
  else await ChatMessage.create({ speaker, content: flavor });

  return { from: current, to: next, roll: roll?.total ?? null, moved };
}

/* -------------------------------------------- */
/*  Sheet tab                                   */
/* -------------------------------------------- */

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "dataset") Object.assign(node.dataset, v);
    else if (k in node && typeof v !== "string") node[k] = v;
    else node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

function iconButton(icon, title, action, key, dir) {
  return el(
    "a",
    { class: `achoo-rep-btn`, title, dataset: { action, key, dir: dir ?? "" } },
    el("i", { class: icon }),
  );
}

function buildRow(item, { key, name, uuid, value }, editable) {
  const i18n = game.i18n;
  const valueInput = el("input", {
    type: "number",
    class: "achoo-rep-value",
    name: valuePath(key),
    value: String(value),
    min: String(REP_MIN),
    max: String(REP_MAX),
    step: "1",
    dataset: { dtype: "Number" },
    disabled: !editable,
  });

  const nameCell = el("input", {
    type: "text",
    class: "achoo-rep-name",
    name: `flags.${MODULE_ID}.${FLAG}.factions.${key}.name`,
    value: name,
    placeholder: i18n.localize("ACHOO.Rep.FactionName"),
    disabled: !editable,
  });

  const head = el("div", { class: "achoo-rep-head" }, nameCell);
  if (uuid)
    head.append(iconButton("fas fa-link", i18n.localize("ACHOO.Rep.OpenSource"), "open", key));

  const controls = el("div", { class: "achoo-rep-controls" });
  if (editable) {
    // {roll down} [-] [value] [+] {roll up} [trash]
    controls.append(
      iconButton(
        "fas fa-dice-d10 achoo-rep-down",
        i18n.localize("ACHOO.Rep.RollWorsen"),
        "roll",
        key,
        "-1",
      ),
      iconButton("fas fa-minus", i18n.localize("ACHOO.Rep.Lower"), "step", key, "-1"),
      valueInput,
      iconButton("fas fa-plus", i18n.localize("ACHOO.Rep.Raise"), "step", key, "1"),
      iconButton(
        "fas fa-dice-d10 achoo-rep-up",
        i18n.localize("ACHOO.Rep.RollImprove"),
        "roll",
        key,
        "1",
      ),
      iconButton("fas fa-trash", i18n.localize("ACHOO.Rep.Remove"), "remove", key),
    );
  } else {
    controls.append(valueInput);
  }

  return el(
    "li",
    { class: "achoo-rep-row", dataset: { key, level: String(value) } },
    el("div", { class: "achoo-rep-line" }, head, controls),
    el("div", { class: "achoo-rep-desc" }, i18n.localize(levelKey(value))),
  );
}

function buildTab(item, editable) {
  const i18n = game.i18n;
  const list = el("ol", { class: "achoo-rep-list" });
  for (const f of listFactions(item)) list.append(buildRow(item, { key: f.id, ...f }, editable));

  const tab = el(
    "div",
    { class: "tab achoo-rep-tab", dataset: { group: "primary", tab: TAB } },
    el("p", { class: "achoo-rep-help" }, i18n.localize("ACHOO.Rep.Help")),
    list,
  );
  if (editable) {
    tab.append(
      el(
        "div",
        { class: "achoo-rep-add" },
        el(
          "a",
          { class: "achoo-rep-btn achoo-rep-addbtn", dataset: { action: "add" } },
          el("i", { class: "fas fa-plus" }),
          " ",
          i18n.localize("ACHOO.Rep.AddFaction"),
        ),
        el("span", { class: "achoo-rep-drophint" }, i18n.localize("ACHOO.Rep.DropHint")),
      ),
    );
  }
  return tab;
}

async function onTabClick(sheet, event) {
  const btn = event.target.closest("[data-action]");
  if (!btn) return;
  event.preventDefault();
  const item = sheet.item;
  const { action, key } = btn.dataset;
  const dir = Number(btn.dataset.dir) || 1;
  if (action === "open") {
    const uuid = getReputation(item).factions[key]?.uuid;
    const doc = uuid ? await fromUuid(uuid) : null;
    return doc?.sheet?.render(true);
  }
  if (!sheet.isEditable) return;
  if (action === "add") return addFaction(item);
  if (action === "remove") return removeFaction(item, key);
  if (action === "step") {
    const current = getReputation(item).factions[key]?.value;
    return setReputation(item, key, clampRep(current) + dir);
  }
  if (action === "roll") return rollReputation(item, key, dir, { noRoll: event.shiftKey });
}

/** Accept a dropped crew item, actor or journal entry as a new faction. */
async function onTabDrop(sheet, event) {
  event.preventDefault();
  event.stopPropagation();
  if (!sheet.isEditable) return;
  const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
  if (!["Item", "Actor", "JournalEntry"].includes(data?.type) || !data.uuid) return;
  const doc = await fromUuid(data.uuid);
  if (!doc) return;
  if (doc.documentName === "Item" && doc.type !== CREW_TYPE) {
    ui.notifications.warn(game.i18n.localize("ACHOO.Rep.DropCrewOnly"));
    return;
  }
  if (doc.uuid === sheet.item.uuid) return;
  return addFaction(sheet.item, { name: doc.name, uuid: doc.uuid });
}

/** Add the Reputation tab to a crew item sheet. Hooked on renderMothershipItemSheet. */
export function injectReputationTab(sheet, html) {
  const item = sheet.item;
  if (item?.type !== CREW_TYPE) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  const form = root?.matches?.("form") ? root : root?.querySelector("form");
  const scope = form ?? root;
  const nav = scope?.querySelector(".sheet-tabs[data-group='primary']");
  const body = scope?.querySelector(".sheet-body");
  if (!nav || !body || nav.querySelector(`[data-tab='${TAB}']`)) return;

  nav.append(
    el("a", { class: "tab-select", dataset: { tab: TAB } }, game.i18n.localize("ACHOO.Rep.Tab")),
  );
  const tab = buildTab(item, sheet.isEditable);
  body.append(tab);

  tab.addEventListener("click", (event) => onTabClick(sheet, event));
  tab.addEventListener("dragover", (event) => event.preventDefault());
  tab.addEventListener("drop", (event) => onTabDrop(sheet, event));

  // Tabs bind before render hooks run, so a re-render falls back to the first
  // tab. Remember the choice and restore it once our tab exists.
  nav.addEventListener("click", (event) => {
    const link = event.target.closest("[data-tab]");
    if (link) sheet._achooActiveTab = link.dataset.tab;
  });
  const tabs = sheet._tabs?.[0];
  if (tabs && sheet._achooActiveTab) tabs.activate(sheet._achooActiveTab);
}

/** Keep stored values whole numbers in range, however they were set. */
export function clampReputationUpdate(item, changes) {
  const rep = foundry.utils.getProperty(changes, `flags.${MODULE_ID}.${FLAG}`);
  if (!rep || typeof rep !== "object") return;
  for (const f of Object.values(rep.factions ?? {})) {
    if (f && typeof f === "object" && "value" in f) f.value = clampRep(f.value);
  }
}

/* -------------------------------------------- */
/*  Macro                                       */
/* -------------------------------------------- */

/** Crew items the user can edit: world items first, then ones on actors. */
function editableCrewItems() {
  const items = game.items.filter((i) => i.type === CREW_TYPE && i.isOwner);
  for (const actor of game.actors) {
    for (const i of actor.items) if (i.type === CREW_TYPE && i.isOwner) items.push(i);
  }
  return items;
}

/**
 * Dialog for the reputation macro: pick crew + faction, then improve or worsen.
 * Pass { item } to limit it to one crew item.
 */
export async function reputationDialog({ item } = {}) {
  const i18n = game.i18n;
  const crews = item ? [item] : editableCrewItems();
  const options = [];
  for (const crew of crews) {
    const label = crew.parent ? `${crew.parent.name} / ${crew.name}` : crew.name;
    for (const f of listFactions(crew)) {
      const name = f.name || i18n.localize("ACHOO.Rep.Unnamed");
      options.push({
        value: `${crew.uuid}|${f.id}`,
        label: `${label}: ${name} (${signed(f.value)})`,
      });
    }
  }
  if (!options.length) {
    ui.notifications.warn(i18n.localize("ACHOO.Rep.NoCrew"));
    return null;
  }

  const content = el(
    "div",
    { class: "achoo-rep-dialog" },
    el(
      "div",
      { class: "form-group" },
      el("label", {}, i18n.localize("ACHOO.Rep.Faction")),
      el(
        "select",
        { name: "target" },
        ...options.map((o) => el("option", { value: o.value }, o.label)),
      ),
    ),
    el(
      "div",
      { class: "form-group" },
      el("label", {}, i18n.localize("ACHOO.Rep.NoRoll")),
      el("input", { type: "checkbox", name: "noRoll" }),
    ),
    el("p", { class: "hint" }, i18n.localize("ACHOO.Rep.DialogHint")),
  ).outerHTML;

  const pick = (dir) => (event, button) => {
    const form = button.form;
    return { target: form.elements.target.value, noRoll: form.elements.noRoll.checked, dir };
  };
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: i18n.localize("ACHOO.Rep.MacroName") },
    content,
    buttons: [
      {
        action: "worsen",
        label: i18n.localize("ACHOO.Rep.Worsen"),
        icon: "fas fa-arrow-down",
        callback: pick(-1),
      },
      {
        action: "improve",
        label: i18n.localize("ACHOO.Rep.Improve"),
        icon: "fas fa-arrow-up",
        callback: pick(1),
        default: true,
      },
    ],
    rejectClose: false,
  });
  if (!choice?.target) return null;
  const [uuid, key] = choice.target.split("|");
  const crew = await fromUuid(uuid);
  if (!crew) return null;
  return rollReputation(crew, key, choice.dir, { noRoll: choice.noRoll });
}

const MACRO_COMMAND = `game.modules.get("${MODULE_ID}").api.reputationDialog();`;

/** Make the "Reputation Roll" world macro once. GM only. Returns the macro. */
export async function createReputationMacro() {
  if (!game.user.isGM) return null;
  const existing = game.macros.find((m) => m.getFlag(MODULE_ID, MACRO_FLAG));
  if (existing) return existing;
  return Macro.create({
    name: game.i18n.localize("ACHOO.Rep.MacroName"),
    type: "script",
    img: "icons/svg/dice-target.svg",
    command: MACRO_COMMAND,
    flags: { [MODULE_ID]: { [MACRO_FLAG]: true } },
  });
}
