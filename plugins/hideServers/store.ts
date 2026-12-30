/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";
import { ChannelStore, GuildStore, IconUtils, SortedGuildStore } from "@webpack/common";

import { answersFor, leavingOut } from "../_shared/answers";
import { hiddenList } from "../_shared/hidden";
import type { Item } from "../_shared/Listed";
import { redraw } from "../_shared/stores";
import { channelLists } from "./channelLists";
import { barWithout, foldersWithout } from "./serverBar";

/**
 * Hidden servers and channels stay exactly as they are in Discord: you are still in them and still
 * get what is sent there. Only what Discord's lists are told is different, so there is nothing to
 * put back, and Show Hidden or switching this off shows every one of them.
 */

const logger = new Logger("HideServers");

/** Whether the plugin is on. While it is off, what you hide only goes on the list */
let on = false;

/** Show Hidden: everything is shown for now, with the plugin left on */
let showing = false;

/** Goes up whenever something else may be out of sight */
let version = 0;
const now = () => version;

function changed() {
    version++;
    redraw("SortedGuildStore", "UserProfileStore", "ChannelListStore");
}

/** With the name each had when it was hidden, for one you are not in any more */
export const servers = hiddenList<string>({ key: "HideServers_Hidden", oldShare: "HideServers_Known", logger, changed });
export const channels = hiddenList<{ name: string; guild: string; }>({ key: "HideServers_Channels", logger, changed });

/** Whether one is out of sight right now */
export const isServerAway = (guildId?: string | null) => on && !showing && servers.has(guildId);
const isChannelAway = (channelId: string) => on && !showing && channels.has(channelId);

// ---------------------------------------------------------------- what Discord is told

const answers = answersFor("HideServers");
const lists = channelLists(answers, now, isChannelAway);

/** For the keyboard shortcuts that go from server to server, and the "new" markers on the server bar */
export const shortcutOrder = leavingOut(now, isServerAway);
export const markedFolders = foldersWithout(now, isServerAway);

export function start() {
    on = true;
    showing = false;

    answers.change("SortedGuildStore", "getGuildsTree", barWithout(now, isServerAway));
    // A server off the bar would still be a mutual server on the profile of everybody in it
    answers.change("UserProfileStore", "getMutualGuilds", leavingOut(now, one => isServerAway(one?.guild?.id ?? one?.id)));
    lists.start();

    changed();
}

export function stop() {
    on = false;
    showing = false;

    answers.giveBack();
    lists.stop();
    changed();
}

/** Show Hidden, and Hide Again */
export function show(next: boolean) {
    if (!on || next === showing) return;

    showing = next;
    changed();
}

export const isShowing = () => showing;

// ---------------------------------------------------------------- the lists

export const load = () => Promise.all([servers.load(), channels.load()]);

/** What is saved was replaced by a sync */
export function reload() {
    servers.reload();
    channels.reload();
}

/** What is wrong right now, for Reqord Settings. Empty when nothing is */
export const problem = () => servers.problem() || channels.problem() || answers.problem();

// ---------------------------------------------------------------- hiding and showing

/** Each of these hands back how to undo it */
export const hideServer = (...guildIds: string[]) => servers.add(guildIds, nameOf);

/** Every server at once, but for the one you are in */
export function hideAll(except?: string | null) {
    const ids: string[] = (SortedGuildStore as any).getFlattenedGuildIds();
    return servers.add(ids.filter(id => id !== except && !servers.has(id)), nameOf);
}

/** Only a channel in a server. A DM is for Hide DMs, and a category is a name over others */
export const canHide = (channel: any): boolean => !!channel?.guild_id && channel.type !== 4;

export const hideChannel = (channel: any) => channels.add([channel.id], () => ({ name: channel.name, guild: channel.guild_id }));

/** One or the other. A server's first channel can have the very same id */
interface Place { guildId?: string; channelId?: string; }

export function unhide(...places: Place[]) {
    const ids = (which: keyof Place) => places.flatMap(place => place[which] ?? []);
    const undos = [servers.remove(ids("guildId")), channels.remove(ids("channelId"))];
    return () => undos.forEach(undo => undo());
}

// ---------------------------------------------------------------- the list of them

export const count = () => servers.size() + channels.size();

const nameOf = (guildId: string): string => GuildStore.getGuild(guildId)?.name ?? servers.get(guildId) ?? guildId;

const iconOf = (guild: any) => guild?.icon && IconUtils.getGuildIconURL({ id: guild.id, icon: guild.icon, size: 64 });

const GONE = "Not on this account";

/** A hidden server as the list shows it */
export function serverInfo(guildId: string): Item & Place {
    const guild = GuildStore.getGuild(guildId);
    return { id: `server-${guildId}`, guildId, name: nameOf(guildId), image: iconOf(guild), square: true, detail: guild ? undefined : GONE };
}

/** A hidden channel, with the server it is in */
export function channelInfo(channelId: string): Item & Place {
    const saved = channels.get(channelId);
    const channel = ChannelStore.getChannel(channelId);
    const guild = GuildStore.getGuild(channel?.guild_id ?? saved?.guild);

    return {
        id: channelId,
        channelId,
        name: "#" + (channel?.name ?? saved?.name ?? channelId),
        image: iconOf(guild),
        square: true,
        detail: !guild ? GONE : channel ? guild.name : `${guild.name} · Deleted`
    };
}
