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
import { Menu } from "@webpack/common";

import { leaveOutResults, switcherPatch } from "../_shared/switcher";
import { canHide, channelCount, channelsProblem, hideChannel, isChannelHidden, loadChannels, reloadChannels, showChannel, startChannels, stopChannels } from "./channels";
import { EyeIcon, HashIcon, ServerIcon } from "./icons";
import { place } from "./menu";
import { settings } from "./settings";
import { count, hideServer, isAway, isHidden, load, problem, reload, showServer, start, stop } from "./store";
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

/** Goes up on every start and stop, so a start that had to wait knows whether it is still the latest one */
let runs = 0;

/**
 * Showing everything hidden for a moment, with the plugin left on: its menus still work, and
 * anything hidden meanwhile goes on the list and out of sight once this ends. Never kept past a
 * restart or a stop, so it cannot be forgotten on.
 */
let showing = false;

function show(next: boolean) {
    if (!alive || next === showing) return;

    showing = next;
    if (next) {
        stop();
        stopChannels();
    } else {
        start();
        startChannels();
    }
}

migratePluginSettings("HideServers", "CustomPluginHideServers");

// Read while Discord is still loading, so what is hidden is never on screen for a moment first
const reading = new Promise(done => setTimeout(done, 0)).then(() => Promise.all([load(), loadChannels()]));

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export default definePlugin({
    name: "HideServers",
    description: "Hide servers and channels from your lists.",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    settings,

    patches: [switcherPatch()],

    /** The quick switcher (Ctrl+K). A channel hidden by itself is left in: only the channel list leaves those out */
    leaveOutHidden(results: any) {
        if (settings.store.switcher) leaveOutResults(results, ({ record }) => isAway(record?.id) || isAway(record?.guild_id));
    },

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
    hubShowing: () => showing,
    hubShow: show,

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

    /** Told by Cloud Sync that the saved copy was replaced */
    dataChanged() {
        reload();
        reloadChannels();
    },

    async start() {
        alive = true;
        const mine = ++runs;

        // Switched off again while the lists were being read, or off and on again - in which case
        // the newer start does this
        await reading;
        if (mine !== runs || showing) return;

        start();
        startChannels();
    },

    stop() {
        alive = false;
        showing = false;
        runs++;

        // The bar goes back to how Discord has it; the list of what was hidden is kept
        stop();
        stopChannels();
    }
});
