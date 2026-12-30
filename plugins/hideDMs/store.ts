/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";
import { ChannelStore, FluxDispatcher, NavigationRouter, SelectedChannelStore, UserStore } from "@webpack/common";

import { answersFor, leavingOut, redraw, truly } from "../_shared/answers";
import { clearOldShare } from "../_shared/oldShare";
import { onOpened } from "../_shared/opened";
import { saved } from "../_shared/saved";
import { newWhileSharing } from "../_shared/share";
import { settings } from "./settings";

/**
 * Hidden DMs stay exactly where they are in Discord. Only what Discord is told when it asks is
 * different: which DMs there are, what is unread in them, who is calling. So there is nothing to
 * put back and nothing to lose, and Show Hidden or switching this off shows every one of them.
 */

const logger = new Logger("HideDMs");

const DM = 1;
const GROUP_DM = 3;

/** channelId -> who it was with when it was hidden, so one that has been closed still has a name */
let hidden = new Map<string, string>();

/** The list as it was, while it is being read again: what is out of sight stays so meanwhile */
let previous: Map<string, string> | null = null;

/** Whether the plugin is on. While it is off a hide only goes on the list */
let on = false;

/** Show Hidden: everything is shown for now, with the plugin left on */
let showing = false;

/** The DM on screen. One you are looking at is never taken out of the list */
let open: string | null = null;

/** Whether Discord has gone back to the page it was closed on, so anything after that is you */
let settled = true;

/** Goes up whenever something else may be out of sight */
let version = 0;

// ---------------------------------------------------------------- what is out of sight

const dms = (): Record<string, any> => ChannelStore.getMutablePrivateChannels() ?? {};

/** What turned up while you share your screen, if Reqord Settings asks for that to be hidden */
const fresh = newWhileSharing(() => Object.keys(dms()), () => changed());

const isNew = (channelId: string) => fresh.isNew(channelId) && channelId in dms();

/** Whether a DM is hidden: by you, or for as long as you share your screen */
export const isHidden = (channelId?: string | null) =>
    !!channelId && (hidden.has(channelId) || !!previous?.has(channelId) || isNew(channelId));

/** Whether a DM is out of sight right now */
export const isAway = (channelId?: string | null) => on && !showing && channelId !== open && isHidden(channelId);

/** Every hidden DM, the ones that are only hidden for the share first */
export function listed(): string[] {
    const forNow = Object.keys(dms()).filter(id => isNew(id) && !hidden.has(id));
    return [...forNow, ...hidden.keys()];
}

export const count = () => listed().length;

/**
 * Have Discord ask again, because something else is out of sight now.
 *
 * It adds up what is unread ahead of time, for the number on the app and on the home button. So
 * when one of these has something unread, it is told to add up again.
 */
function changed(ids: string[] = Object.keys(dms())) {
    version++;

    const unread = ids.some(id => truly("ReadStateStore", "getMentionCount", id) > 0);

    redraw("PrivateChannelSortStore", "PrivateChannelReadStateStore", "IncomingCallStore", "AppViewStore");
    if (!unread) return;

    redraw("ReadStateStore");
    FluxDispatcher.dispatch({ type: "RECOMPUTE_READ_STATES" } as any);
}

// ---------------------------------------------------------------- what Discord is told

const answers = answersFor("HideDMs");

function changeAnswers() {
    const without = leavingOut(() => version, isAway);

    // The list itself, and everything else that goes by it: Alt+Up and Down, the inbox, invites
    answers.change("PrivateChannelSortStore", "getPrivateChannelIds", without);

    // Unread badges, sounds and notifications
    answers.change("ReadStateStore", "getMentionCount", (n, id) => isAway(id) ? 0 : n);
    answers.change("ReadStateStore", "getMentionChannelIds", without);
    answers.change("UserGuildSettingsStore", "allowNoMessages", (quiet, channel) => quiet || isAway(channel?.id));

    // Somebody calling
    answers.change("IncomingCallStore", "getIncomingCallChannelIds", without);
    answers.change("IncomingCallStore", "getIncomingCalls", leavingOut(() => version, call => isAway(call?.channel?.id)));
    answers.change("IncomingCallStore", "getFirstIncomingCallId", function (id) {
        return isAway(id) ? this.getIncomingCallChannelIds().values().next().value ?? null : id;
    });
    answers.change("IncomingCallStore", "hasIncomingCalls", function (any) {
        return any && this.getIncomingCallChannelIds().size > 0;
    });

    // The home button goes back to the last DM you had open
    answers.change("AppViewStore", "getHomeLink", link => {
        const id = /^\/channels\/@me\/(\d+)/.exec(String(link))?.[1];
        return isAway(id) ? "/channels/@me" : link;
    });

    // Suggestions before anything is typed: forwarding a message, a new tab
    answers.change("QuickSwitcherStore", "getChannelHistory", without);
    answers.change("FrecencyStore", "getFrequentlyWithoutFetchingLatest", leavingOut(() => version, one => isAway(one?.id)));

    // Vencord's PinDMs draws the DMs you pinned itself, from a list of its own
    const pins = (window as any).Vencord?.Plugins?.plugins?.PinDMs;
    if (typeof pins?.isChannelHidden === "function" && typeof pins.getAllUncollapsedChannels === "function") {
        answers.changeOn(pins, "isChannelHidden", function (gone, section, row) {
            if (gone || !this.isChannelIndex(section, row)) return gone;

            const { channel, category } = this.getChannel(section, row, this.instance?.props?.channels ?? {});
            return !!category?.channels?.length && (!channel || isAway(channel.id));
        });
        answers.changeOn(pins, "getAllUncollapsedChannels", ids => ids.filter((id: string) => !isAway(id)));
    }
}

const most = 20;
let waiting: string[] = [];

/** The DMs with something unread in them, which Discord draws above your servers */
function withUnread(): string[] {
    const ids: string[] = truly("PrivateChannelSortStore", "getPrivateChannelIds") ?? [];
    const now = ids.filter(id => !isAway(id) && truly("ReadStateStore", "getMentionCount", id) > 0).slice(0, most);

    // The same one for as long as nothing changed, or Discord would draw it again every time
    if (now.length !== waiting.length || now.some((id, i) => id !== waiting[i])) waiting = now;
    return waiting;
}

let watchesUnread = false;

/**
 * Discord only works out which DMs those are when a message comes in, so hiding or showing one
 * would leave it as it was. From the first time this plugin is on, it is worked out whenever
 * Discord asks. That says the same as Discord does, only never late, so it stays after a stop.
 */
function watchUnread() {
    if (watchesUnread) return;
    watchesUnread = true;

    answersFor("HideDMs").change("PrivateChannelReadStateStore", "getUnreadPrivateChannelIds", withUnread);

    FluxDispatcher.subscribe("MESSAGE_ACK", ({ channelId }: any) => {
        if (channelId in dms()) redraw("PrivateChannelReadStateStore");
    });
}

// ---------------------------------------------------------------- persistence

const disk = saved<[string, string][] | Record<string, string>>({
    key: "HideDMs_Hidden",
    logger,
    keeps: () => settings.store.persist,
    take(stored) {
        hidden = new Map([...(Array.isArray(stored) ? stored : Object.entries(stored)), ...hidden]);
    },
    current: () => [...hidden],
    clear() {
        previous ??= hidden;
        hidden = new Map();
    }
});

const { save } = disk;
export const { isLoaded } = disk;

/** "Keep after restart" was switched on or off */
export const keepSaved = disk.keep;
export const forgetSaved = disk.forget;

/** What is wrong right now, for Reqord Settings. Empty when nothing is */
export const problem = () => disk.problem() || answers.problem();

export async function load() {
    await disk.load();

    await clearOldShare("HideDMs_Known", logger, ids => {
        for (const id of ids) hidden.delete(id);
        save();
    });

    previous = null;
    if (on) changed();
}

/** What is saved was replaced by a sync */
export function reload() {
    disk.invalidate();
    void load();
}

// ---------------------------------------------------------------- hiding and showing

/** Take the DM on screen off it, when it is one that is hidden */
function leaveHidden() {
    if (on && !showing && isHidden(open)) NavigationRouter.transitionTo("/channels/@me");
}

export function hideChat(...ids: string[]) {
    for (const id of ids) hidden.set(id, nameOf(id));
    save();

    changed(ids);
    if (open && ids.includes(open)) leaveHidden();
}

export function showChat(...ids: string[]) {
    for (const id of ids) {
        hidden.delete(id);
        previous?.delete(id);
    }
    save();

    fresh.know(...ids);
    changed(ids);
}

/** Every DM in the list, but for the one on screen */
export function hideAll() {
    const now = SelectedChannelStore.getCurrentlySelectedChannelId();
    const ids: string[] = truly("PrivateChannelSortStore", "getPrivateChannelIds") ?? [];

    hideChat(...ids.filter(id => id !== now && !hidden.has(id)));
}

export const showAll = () => showChat(...listed());

/** Show Hidden, and Hide Again */
export function show(next: boolean) {
    if (!on || next === showing) return;

    showing = next;
    changed();
    leaveHidden();
}

export const isShowing = () => showing;

// ---------------------------------------------------------------- coming and going

const pageOf = (path = window.location?.pathname ?? "") => /^\/channels\/@me\/(\d+)/.exec(path)?.[1] ?? null;

/**
 * Another chat or page is on screen.
 *
 * Going to a hidden DM is asking for it back, so it is taken off the list for good. Not while Show
 * Hidden is on, which is only looking, and not for the DM of the call you are in: that is shown
 * for as long as you are on it.
 */
function onSelect({ channelId }: any) {
    const next: string | null = channelId ?? null;
    const byYou = settled;
    settled = true;
    if (next === open) return;

    const last = open;
    open = next;

    if (next && isAwayUnlessOpen(next)) {
        // Where Discord was closed, with Show Hidden on. That is over now
        if (!byYou) return void setTimeout(leaveHidden, 0);
        if (next !== SelectedChannelStore.getVoiceChannelId()) return showChat(next);
    }

    const ids = [last, next].filter(isHidden) as string[];
    if (ids.length) changed(ids);
}

const isAwayUnlessOpen = (channelId: string) => on && !showing && isHidden(channelId);

/** You wrote in it, here or on your phone, so it is not somebody new turning up during a share */
function onMessage({ channelId, message }: any) {
    if (isNew(channelId) && message?.author?.id === UserStore.getCurrentUser()?.id) fresh.know(channelId);
}

/** You asked for it from somewhere else, and stayed where you are */
function onAsked(channelId: string) {
    if (isAwayUnlessOpen(channelId)) showChat(channelId);
}

let stopAsked = () => { };

export async function start() {
    on = true;
    showing = false;

    // Before Discord has gone back to where it was, the address already says where that is
    open = SelectedChannelStore.getCurrentlySelectedChannelId() ?? pageOf();
    settled = !!open || !!window.location?.pathname?.startsWith("/channels/");

    changeAnswers();
    watchUnread();

    FluxDispatcher.subscribe("CHANNEL_SELECT", onSelect);
    FluxDispatcher.subscribe("MESSAGE_CREATE", onMessage);
    stopAsked = onOpened(onAsked);
    fresh.start();

    if (disk.isLoaded()) changed();
    else await load();

    leaveHidden();
}

export function stop() {
    on = false;
    showing = false;

    FluxDispatcher.unsubscribe("CHANNEL_SELECT", onSelect);
    FluxDispatcher.unsubscribe("MESSAGE_CREATE", onMessage);
    stopAsked();
    fresh.stop();

    answers.giveBack();
    changed();
}

// ---------------------------------------------------------------- names

/** Who a DM is with. The saved name for one that has been closed */
function nameOf(channelId: string): string {
    const channel: any = ChannelStore.getChannel(channelId);
    if (channel?.name) return channel.name;

    const people = (channel?.recipients ?? [])
        .map((id: string) => UserStore.getUser(id))
        .map((user: any) => user?.globalName ?? user?.username)
        .filter(Boolean);

    return people.join(", ") || hidden.get(channelId) || channelId;
}

/** A hidden DM as the settings list draws it: a face, a name and a quieter line */
export function infoOf(channelId: string): { name: string; image: string | null; detail: string; group: boolean; } {
    const channel: any = ChannelStore.getChannel(channelId);
    const group = channel?.type === GROUP_DM;
    const ids: string[] = channel?.recipients ?? [];
    const user: any = !group && ids[0] ? UserStore.getUser(ids[0]) : null;

    const detail = [
        group ? `Group · ${ids.length + 1} ${ids.length ? "members" : "member"}` : user ? "@" + user.username : "DM",
        isNew(channelId) && !hidden.has(channelId) && "Hidden while you share",
        !(channelId in dms()) && "Closed"
    ];

    return {
        name: nameOf(channelId),
        image: user?.getAvatarURL?.(undefined, 64) ?? null,
        detail: detail.filter(Boolean).join(" · "),
        group
    };
}

/** The DM a menu on a person is about, or the DM or group itself. Null for a server's channel */
export function dmOf(channel?: any, user?: any): string | null {
    const withThem = user && ChannelStore.getDMFromUserId(user.id);
    if (withThem) return withThem;

    if (user ? channel?.type === DM : channel?.type === DM || channel?.type === GROUP_DM) return channel.id;
    return null;
}
