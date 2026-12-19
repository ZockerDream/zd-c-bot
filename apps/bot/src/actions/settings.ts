import { z } from "zod";
import { CATEGORIES, findOption, formatSetting, parseSetting, type SettingOption } from "@zdc/shared";
import { ActionError, defineAction } from "../core/action.js";
import { writeAudit } from "../core/audit.js";
import { getSetting, setSetting } from "../core/settings-store.js";

const category = z.enum(CATEGORIES);

function option(categoryName: string, name: string): SettingOption {
  const o = findOption(categoryName, name);
  if (!o) throw new ActionError("settings.unknown_option");
  return o;
}

export const settingsGet = defineAction({
  name: "settings.get",
  rights: "admin",
  input: z.object({ category, option: z.string().min(1) }),
  command: "/einstellungen kategorie option",
  dashboard: "offen",
  async run(ctx, input) {
    const o = option(input.category, input.option);
    const value = await getSetting<boolean | number | string | null>(ctx.db, ctx.guildId, o.key);
    return { option: o, value, text: formatSetting(o, value) };
  }
});

export const settingsSet = defineAction({
  name: "settings.set",
  rights: "admin",
  input: z.object({ category, option: z.string().min(1), value: z.string() }),
  command: "/einstellungen kategorie option wert",
  dashboard: "offen",
  async run(ctx, input) {
    const o = option(input.category, input.option);
    const parsed = parseSetting(o, input.value);
    if (!parsed.ok) throw new ActionError(`settings.${parsed.error}`, { values: (o.values ?? []).join(", ") });
    const old = await getSetting<unknown>(ctx.db, ctx.guildId, o.key);
    await setSetting(ctx.db, ctx.guildId, o.key, parsed.value, ctx.actorId);
    await writeAudit(ctx.db, ctx.client, {
      guildId: ctx.guildId,
      actorType: ctx.source === "dashboard" ? "dashboard" : "user",
      actorId: ctx.actorId,
      source: ctx.source === "dashboard" ? "dashboard" : "command",
      eventType: "settings.changed",
      targetType: "setting",
      targetId: o.key,
      payload: { old, new: parsed.value },
      group: "settings"
    });
    return { option: o, value: parsed.value, text: formatSetting(o, parsed.value) };
  }
});

export const settingsToggle = defineAction({
  name: "settings.toggle",
  rights: "admin",
  input: z.object({ category, option: z.string().min(1) }),
  command: "/einstellungen kategorie option wert (ja/nein) oder Panel-Button",
  dashboard: "offen",
  async run(ctx, input) {
    const o = option(input.category, input.option);
    if (o.type !== "boolean") throw new ActionError("settings.invalid_boolean");
    const current = await getSetting<boolean>(ctx.db, ctx.guildId, o.key);
    return settingsSet.run(ctx, { category: input.category, option: input.option, value: current ? "nein" : "ja" });
  }
});
