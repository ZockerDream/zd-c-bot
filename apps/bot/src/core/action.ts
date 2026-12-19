import type { ZodType } from "zod";
import type { MessageKey } from "@zdc/shared";
import type { Ctx } from "./ctx.js";

/** Fehler mit übersetzbarer Meldung. Wird dem Aufrufer (Befehl oder Dashboard) angezeigt. */
export class ActionError extends Error {
  constructor(
    public key: MessageKey,
    public vars: Record<string, string | number> = {}
  ) {
    super(key);
  }
}

export interface ActionDef<I = unknown, O = unknown> {
  name: string;
  /** public: alle Mitglieder. admin: Verwaltungsrolle oder Server-Eigentümer. */
  rights: "public" | "admin";
  input: ZodType<I>;
  /** Slash-Command, der die Aktion aufruft (z. B. "/mod ban"). */
  command: string;
  /** Dashboard-Route. "offen" bis das Dashboard gebaut ist. */
  dashboard: string;
  run(ctx: Ctx, input: I): Promise<O>;
}

export function defineAction<I, O>(def: ActionDef<I, O>): ActionDef<I, O> {
  return def;
}

/** Rechteprüfung kommt vom Aufrufer (er kennt das Mitglied); hier wird nur Eingabe geprüft und ausgeführt. */
export async function execute<I, O>(def: ActionDef<I, O>, ctx: Ctx, rawInput: unknown): Promise<O> {
  const input = def.input.parse(rawInput);
  return def.run(ctx, input);
}
