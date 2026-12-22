/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./shared.css";

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { migratePluginSettings } from "@api/Settings";
import definePlugin from "@utils/types";
import { Channel, User } from "@vencord/discord-types";
import { ChannelStore, FluxDispatcher, Menu } from "@webpack/common";

import { EyeIcon, MailOffIcon } from "./icons";
import { knownList } from "./known";
import { place } from "./menu";
import { settings } from "./settings";
import { count, forgetFresh, hideChat, hideFresh, hideWaiting, hidJustNow, invalidate, isHidden, isLoaded, isWaiting, listNow, load, noteMessage, noteReal, pause, problem, reapply, resume, setOn, showAll, showChat } from "./store";
import { About } from "./ui";
import { done } from "./undo";

/**
 * Work out which conversation a menu is about.
 *
 * Right clicking a conversation hands us one directly. Right clicking a person often does
 * not, so their DM is looked up from them instead.
 */
function resolveChannelId(channel?: Channel, user?: User) {
    return channel?.id ?? (user && ChannelStore.getDMFromUserId(user.id)) ?? undefined;
}

function entry(channelId: string) {
    const away = isHidden(channelId);
    const Icon = away ? EyeIcon : MailOffIcon;

    return (
        <Menu.MenuItem
            id="vc-chd-dm"
            key="vc-chd-dm"
            label={away ? "Unhide DM" : "Hide DM"}
            icon={Icon}
            leadingAccessory={{ type: "icon", icon: Icon }}
            action={() => away
                ? done("Unhide DM", () => showChat(channelId), () => hideChat(channelId))
                : done("Hide DM", () => hideChat(channelId), () => showChat(channelId))}
        />
    );
}

const channelCtx: NavContextMenuPatchCallback = (children, { channel }: { channel?: Channel; }) => {
    if (!settings.store.channelMenu) return;
    // a DM or a group DM: a server's channels are Hide Servers' to hide
    if (channel && channel.type !== 1 && channel.type !== 3) return;

    const channelId = resolveChannelId(channel);
    if (channelId) place(children, 20, entry(channelId));
};

const userCtx: NavContextMenuPatchCallback = (children, { channel, user }: { channel?: Channel; user?: User; }) => {
    if (!settings.store.userMenu) return;

    const channelId = resolveChannelId(channel, user);
    if (channelId) place(children, 20, entry(channelId));
};

/**
 * Opening a hidden conversation on purpose is what stops it being hidden.
 *
 * Search, a profile, the friends list - anything that reaches a conversation Discord has
 * closed brings it back, and that is a clear enough statement of intent to take it off the
 * list. Without this it would be put away again a moment later and look broken.
 */
const reopen = (action: any) => {
    // Moving to another conversation is what frees the one that was being waited on. After
    // this dispatch rather than inside it: hiding is a dispatch of its own.
    setTimeout(hideWaiting, 0);

    // Opening one while they are all showing is reading it, not asking for it back for good.
    if (peeking) return;

    // Still on screen only because you were in it. Selecting it again is not asking for it
    // to be unhidden.
    if (isWaiting(action?.channelId)) return;

    // Not in the moment after a hide: closing the conversation on screen makes Discord
    // select another, and once that was this one coming straight back.
    if (hidJustNow()) return;

    // Decided now, while the checks above still describe this select. Only the showing waits
    // until the dispatch is over, because it is a dispatch of its own.
    const channelId = action?.channelId;
    if (isHidden(channelId)) setTimeout(() => void (isHidden(channelId) && showChat(channelId)), 0);
};

/** A call ending frees the conversation it was in, the same way leaving it does */
const afterCall = () => void setTimeout(hideWaiting, 0);

/** Kept up with while hidden, so a conversation comes back where its newest message puts it */
const onMessage = (action: any) => noteMessage(action?.channelId, action?.message?.id, action?.message?.author?.id);

/** Which conversations were in the list the last time the plugin was on */
const known = knownList("HideDMs_Known", listNow, isHidden);

/** Show again conversations the share hid */
const showFresh = (ids: string[]) => ids.forEach(id => showChat(id));

/** Screen Share Protection says the share is over: show what only the share hid */
const onShareEnded = () => void setTimeout(() => alive && known.shareEnded(showFresh), 0);

/** Put away what turned up while the plugin could not see, if asked to, and take the list down */
function catchUp() {
    known.catchUp(!!settings.store.hideNew, hideFresh, showFresh);
}

/** The hiding-again booked by a reconnect, so switching off can call it off */
let connectTimer: ReturnType<typeof setTimeout> | null = null;

function cancelConnect() {
    if (connectTimer) clearTimeout(connectTimer);
    connectTimer = null;
}

/** Discord rebuilds its conversations on every reconnect, so what was hidden is said again */
const afterConnect = () => {
    // Nothing taken down between the reconnect and the catching up: that is the gap new
    // conversations come in through.
    known.cancel();

    // Out of the dispatch this is riding on: hiding is a dispatch of its own, and none can
    // happen inside another.
    cancelConnect();
    connectTimer = setTimeout(() => {
        connectTimer = null;

        // Switched off in the moment between, which has already put everything back.
        if (!alive) return;

        reapply();
        catchUp();
    }, 0);
};

/**
 * A conversation opened or closed while the plugin is on: seen, so not new next time - or,
 * while the screen is shared, somebody new turning up live, hidden until the share ends.
 * After this dispatch rather than inside it: hiding is a dispatch of its own.
 */
const onListChange = (action: any) => {
    noteReal(action);
    setTimeout(() => alive && known.arrived(hideFresh), 0);
};

/** Whether the plugin is meant to be on */
let alive = false;

/**
 * Showing everything hidden for a moment, with the plugin left on: its menus still work, and
 * anything hidden meanwhile goes on the list and out of sight once this ends. Never kept past a
 * restart or a stop, so it cannot be forgotten on.
 */
let peeking = false;

function peek(next: boolean) {
    if (!alive || next === peeking) return;
    peeking = next;
    // the same as off, as far as the list goes: all back in it, and a hide only noted
    setOn(!next);
    if (next) pause();
    else resume();
}

/**
 * Goes up on every start and stop. A start that had to wait checks it is still the latest
 * one: off and on again while the first was waiting is a second start, and only that one
 * should carry on.
 */
let runs = 0;

migratePluginSettings("HideDMs", "CustomPluginHideDMs");

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export default definePlugin({
    name: "HideDMs",
    description: "Hide conversations from your DM list.",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    settings,

    /** What is wrong right now, for Reqord Settings. Empty when nothing is */
    hubProblem: problem,

    /** One line for Reqord Settings: how many are hidden */
    hubSummary() {
        const n = count();
        return n ? `${plural(n, "DM")} hidden` : "";
    },

    /** For Reqord's quick toggles: whether it is showing what it hides for now, and a way to switch */
    hubShowing: () => peeking,
    hubShow: (next: boolean) => peek(next),

    settingsAboutComponent: () => (
        <About
            menus
            icon={MailOffIcon}
            title="Hide conversations from your DM list"
            steps={[
                <>Right-click a DM or a person and choose <strong>Hide DM</strong>.</>,
                <>A new message keeps it hidden, unread for later. Opening it from search or a profile unhides it.</>,
                <>Unhide any of them from the list below.</>
            ]}
        />
    ),

    contextMenus: {
        "channel-context": channelCtx,
        "gdm-context": channelCtx,
        "user-context": userCtx,
        // the ... menu on a profile, which hands over a person the same way
        "user-profile-actions": userCtx,
        "user-profile-overflow-menu": userCtx
    },

    /** Told by Cloud Sync that the saved copy was replaced, so the next start reads it again */
    dataChanged() {
        // Finished now rather than in bursts: the list is about to be replaced, and anything
        // still hidden from the old one would have nothing left to bring it back.
        showAll(false);
        invalidate();
    },

    async start() {
        // Only the first start reads from disk. After that the list is already in memory,
        // and not waiting is what lets switching back on happen at once.
        alive = true;
        const mine = ++runs;
        if (!isLoaded()) {
            await load();

            // Switched off again while the list was being read, or off and on again - in
            // which case the newer start does this.
            if (mine !== runs) return;
        }

        setOn(true);
        resume();

        FluxDispatcher.subscribe("CHANNEL_SELECT", reopen);
        FluxDispatcher.subscribe("VOICE_CHANNEL_SELECT", afterCall);
        FluxDispatcher.subscribe("MESSAGE_CREATE", onMessage);
        FluxDispatcher.subscribe("CONNECTION_OPEN", afterConnect);
        FluxDispatcher.subscribe("CHANNEL_CREATE", onListChange);
        window.addEventListener("vc-share-ended", onShareEnded);
        FluxDispatcher.subscribe("CHANNEL_DELETE", onListChange);

        await known.load();
        if (mine === runs) catchUp();
    },

    stop() {
        alive = false;
        peeking = false;
        runs++;
        cancelConnect();
        // Before they come back on screen, while the hidden ones are still the hidden ones
        known.leave();
        FluxDispatcher.unsubscribe("CHANNEL_CREATE", onListChange);
        window.removeEventListener("vc-share-ended", onShareEnded);
        FluxDispatcher.unsubscribe("CHANNEL_DELETE", onListChange);
        FluxDispatcher.unsubscribe("CHANNEL_SELECT", reopen);
        FluxDispatcher.unsubscribe("VOICE_CHANNEL_SELECT", afterCall);
        FluxDispatcher.unsubscribe("MESSAGE_CREATE", onMessage);
        FluxDispatcher.unsubscribe("CONNECTION_OPEN", afterConnect);

        // Back on screen, still on the list. Switching the plugin off should give the
        // conversations back without forgetting which ones you had put away.
        setOn(false);
        pause();
        known.giveBack(forgetFresh);
    }
});
