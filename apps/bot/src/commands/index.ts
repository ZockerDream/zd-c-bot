import type { Command } from "../core/interactions.js";
import type { ComponentHandler } from "../core/interactions.js";
import * as einstellungen from "./einstellungen.js";
import * as bank from "./bank.js";
import * as casino from "./casino.js";
import * as mitglied from "./mitglied.js";
import * as mod from "./mod.js";
import * as ticket from "./ticket.js";
import * as automod from "./automod.js";
import * as autorollen from "./autorollen.js";
import * as musik from "./musik.js";
import * as log from "./log.js";
import * as nutzerdaten from "./nutzerdaten.js";
import * as ping from "./ping.js";

export const commands: Command[] = [
  ping,
  { data: mod.data, execute: mod.executeCommand },
  { data: mitglied.data, execute: mitglied.executeCommand },
  { data: bank.data, execute: bank.executeCommand },
  { data: casino.data, execute: casino.executeCommand },
  { data: ticket.data, execute: ticket.executeCommand, autocomplete: ticket.autocomplete },
  { data: automod.data, execute: automod.executeCommand },
  { data: autorollen.data, execute: autorollen.executeCommand },
  { data: musik.data, execute: musik.executeCommand, autocomplete: musik.autocomplete },
  { data: log.data, execute: log.executeCommand },
  { data: nutzerdaten.data, execute: nutzerdaten.executeCommand },
  { data: einstellungen.data, execute: einstellungen.execute_, autocomplete: einstellungen.autocomplete }
];

export const handlers: ComponentHandler[] = [einstellungen.handler, mod.handler, mitglied.handler, bank.handler, casino.handler, ticket.handler, log.handler, nutzerdaten.handler];
