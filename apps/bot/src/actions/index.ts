import type { ActionDef } from "../core/action.js";
import { bankAdjust, bankBalance, bankDaily, bankLeaderboard, bankTransfer } from "./bank.js";
import { casinoBlackjackAct, casinoBlackjackStart, casinoRoulette } from "./casino.js";
import { ticketAddUser, ticketCategoryAdd, ticketCategoryList, ticketCategoryRemove, ticketClaim, ticketClose, ticketList, ticketOpen, ticketPanel, ticketPriority } from "./tickets.js";
import { automodListEdit, automodOverview, automodRuleSet, automodStepRemove, automodStepSet, autoroleAdd, autoroleList, autoroleRemove } from "./automod.js";
import { musicLoop, musicPause, musicPlay, musicQueue, musicRemove, musicShareNow, musicShuffle, musicSkip, musicStop, musicVolume, playlistDelete, playlistImport, playlistList, playlistLoad, playlistSave, playlistShare } from "./music.js";
import { logDelete, logExport, logList } from "./logs.js";
import { userdataDelete, userdataExport, userdataSearch } from "./userdata.js";
import { memberInfo, memberList, memberNick, memberRoleAdd, memberRoleRemove } from "./members.js";
import { modBan, modHistory, modKick, modLift, modTimeout, modWarn } from "./moderation.js";
import { settingsGet, settingsSet, settingsToggle } from "./settings.js";

/**
 * Aktions-Register. Jede Aktion nennt ihren Slash-Command und ihre Dashboard-Route.
 * Dashboard "offen" heißt: Das Dashboard ist noch nicht gebaut. Der Paritätstest meldet das nur,
 * bricht aber nur bei fehlendem Befehl ab.
 */
export const actions: ActionDef<any, any>[] = [
  settingsGet, settingsSet, settingsToggle,
  modWarn, modTimeout, modKick, modBan, modLift, modHistory,
  memberInfo, memberList, memberRoleAdd, memberRoleRemove, memberNick,
  bankBalance, bankDaily, bankTransfer, bankLeaderboard, bankAdjust,
  casinoRoulette, casinoBlackjackStart, casinoBlackjackAct,
  ticketCategoryAdd, ticketCategoryRemove, ticketCategoryList, ticketOpen, ticketClaim, ticketPriority, ticketAddUser, ticketClose, ticketList, ticketPanel,
  automodRuleSet, automodListEdit, automodStepSet, automodStepRemove, automodOverview, autoroleAdd, autoroleRemove, autoroleList,
  musicPlay, musicStop, musicPause, musicSkip, musicVolume, musicShuffle, musicLoop, musicRemove, musicQueue, musicShareNow,
  playlistSave, playlistList, playlistLoad, playlistDelete, playlistShare, playlistImport,
  logList, logExport, logDelete, userdataSearch, userdataExport, userdataDelete
];
