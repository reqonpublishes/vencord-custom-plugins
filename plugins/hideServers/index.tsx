/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./shared.css";

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { migratePluginSettings } from "@api/Settings";
import definePlugin from "@utils/types";
import { Channel, Guild } from "@vencord/discord-types";
import { FluxDispatcher, Menu } from "@webpack/common";

import { canHide, channelCount, channelsProblem, hideChannel, invalidateChannels, isChannelHidden, loadChannels, showChannel, startChannels, stopChannels } from "./channels";
import { EyeIcon, HashIcon, ServerIcon } from "./icons";
import { knownList } from "./known";
import { place } from "./menu";
import { unwatchMutuals, watchMutuals } from "./mutuals";
import { settings } from "./settings";
import { count, hideFresh, hideServer, invalidate, isHidden, isLoaded, listNow, load, problem, showServer, start, stop } from "./store";
import { leaveOutHidden, setSwitcher } from "./switcher";
import { About } from "./ui";
import { done } from "./undo";

const guildCtx: NavContextMenuPatchCallback = (children, { guild }: { guild?: Guild; }) => {
    if (!guild?.id || !settings.store.guildMenu) return;

    const away = isHidden(guild.id);
    const Icon = away ? EyeIcon : ServerIcon;

    place(children, 20,
        <Menu.MenuItem
            id="vc-chs-server"
            key="vc-chs-server"
            label={away ? "Unhide Server" : "Hide Server"}
            icon={Icon}
            leadingAccessory={{ type: "icon", icon: Icon }}
            action={() => away
                ? done("Unhide Server", () => showServer(guild.id), () => hideServer(guild.id))
                : done("Hide Server", () => hideServer(guild.id), () => showServer(guild.id))}
        />
    );
};

/** A channel in a server: taken off the channel list, or put back */
const channelCtx: NavContextMenuPatchCallback = (children, { channel }: { channel?: Channel; }) => {
    if (!canHide(channel) || !settings.store.channelMenu) return;

    const away = isChannelHidden(channel!.id);
    const Icon = away ? EyeIcon : HashIcon;

    place(children, 21,
        <Menu.MenuItem
            id="vc-chs-channel"
            key="vc-chs-channel"
            label={away ? "Unhide Channel" : "Hide Channel"}
            icon={Icon}
            leadingAccessory={{ type: "icon", icon: Icon }}
            action={() => away
                ? done("Unhide Channel", () => showChannel(channel!.id), () => hideChannel(channel!.id))
                : done("Hide Channel", () => hideChannel(channel!.id), () => showChannel(channel!.id))}
        />
    );
};

/** Whether the plugin is meant to be on */
let alive = false;

/**
 * Goes up on every start and stop. A start that had to wait checks it is still the latest
 * one: off and on again while the first was waiting is a second start, and only that one
 * should carry on.
 */
let runs = 0;

/**
 * Which servers you were in the last time the plugin was on. A share hides none of them: a
 * server is only new because you just joined it, and it going missing looks like a bug.
 */
const known = knownList("HideServers_Known", listNow, isHidden, false);

/** Put away what was joined while the plugin could not see, if asked to, and take the list down */
function catchUp() {
    known.catchUp(!!settings.store.hideNew, hideFresh, ids => ids.forEach(id => showServer(id)));
}

/** The catching up booked by a reconnect, so switching off can call it off */
let connectTimer: ReturnType<typeof setTimeout> | null = null;

function cancelConnect() {
    if (connectTimer) clearTimeout(connectTimer);
    connectTimer = null;
}

/** Discord sends every server again on a reconnect, including any joined meanwhile */
const afterConnect = () => {
    known.cancel();

    cancelConnect();
    connectTimer = setTimeout(() => {
        connectTimer = null;

        // Switched off in the moment between: nothing is new to an off plugin.
        if (alive) catchUp();
    }, 0);
};

/**
 * Showing everything hidden for a moment, with the plugin left on: its menus still work, and
 * anything hidden meanwhile goes on the list and out of sight once this ends. Never kept past a
 * restart or a stop, so it cannot be forgotten on.
 */
let peeking = false;

function peek(next: boolean) {
    if (!alive || next === peeking) return;
    peeking = next;
    if (next) {
        stop();
        stopChannels();
    } else {
        start();
        startChannels();
    }
}

/** A server joined or left while the plugin is on: seen, so not new next time */
const onListChange = () => void setTimeout(() => alive && known.arrived(hideFresh), 0);

migratePluginSettings("HideServers", "CustomPluginHideServers");

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export default definePlugin({
    name: "HideServers",
    description: "Hide servers and channels from your lists.",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    settings,

    patches: [
        {
            // Where the quick switcher settles on its results, before picking the selected one
            find: 'static displayName="QuickSwitcherStore"',
            replacement: {
                match: /\i=(\i);(?=var \i=\1,\i=\i;switch\(\i\)\{case \i\.\i\.USER_GLOBAL:)/,
                replace: "$&$self.leaveOutHidden($1);"
            }
        }
    ],

    leaveOutHidden,

    /** Everything but the quick switcher works without the patch, so switching on never waits for a reload */
    patchesLive: () => true,

    /** What is wrong right now, for Reqord Settings. Empty when nothing is */
    hubProblem: () => problem() || channelsProblem(),

    /** One line for Reqord Settings: how many are hidden */
    hubSummary() {
        const parts = [count() && plural(count(), "server"), channelCount() && plural(channelCount(), "channel")].filter(Boolean);
        return parts.length ? parts.join(", ") + " hidden" : "";
    },

    /** For Reqord's quick toggles: whether it is showing what it hides for now, and a way to switch */
    hubShowing: () => peeking,
    hubShow: (next: boolean) => peek(next),

    settingsAboutComponent: () => (
        <About
            menus
            icon={ServerIcon}
            title="Hide servers and channels"
            steps={[
                <>Right-click a server and choose <strong>Hide Server</strong>, or a channel and choose <strong>Hide Channel</strong>.</>,
                <>You stay in it and still get its messages. It is just not shown in the list.</>,
                <>Unhide any of them from the list below.</>
            ]}
        />
    ),

    contextMenus: {
        "guild-context": guildCtx,
        "channel-context": channelCtx
    },

    /** Told by Cloud Sync that the saved copy was replaced, so the next start reads it again */
    dataChanged() {
        invalidate();
        invalidateChannels();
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
        await loadChannels();
        if (mine !== runs) return;

        start();
        startChannels();
        setSwitcher(true);
        watchMutuals();
        FluxDispatcher.subscribe("CONNECTION_OPEN", afterConnect);
        FluxDispatcher.subscribe("GUILD_CREATE", onListChange);
        FluxDispatcher.subscribe("GUILD_DELETE", onListChange);

        await known.load();
        if (mine === runs) catchUp();
    },

    stop() {
        alive = false;
        peeking = false;
        runs++;
        cancelConnect();
        known.leave();
        FluxDispatcher.unsubscribe("CONNECTION_OPEN", afterConnect);
        FluxDispatcher.unsubscribe("GUILD_CREATE", onListChange);
        FluxDispatcher.unsubscribe("GUILD_DELETE", onListChange);
        unwatchMutuals();
        // The bar goes back to how Discord has it; the list of what was hidden is kept.
        stop();
        stopChannels();
        setSwitcher(false);
    }
});
