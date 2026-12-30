/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Settings } from "@api/Settings";
import { Logger } from "@utils/Logger";

import { offList, onAtLoad } from "../_shared/atLoad";
import {
    BellIcon, BoltIcon, BookmarkIcon, ChatAddIcon, ChatOffIcon, ClockIcon, IconComponent, InspectIcon, MailIcon, MailOffIcon, PersonAddIcon, PersonOffIcon, PhoneIcon, PhoneOffIcon, ProfileIcon, RefreshIcon, ServerOffIcon, ShieldIcon, SpeedIcon, TimerIcon
} from "../_shared/icons";
import { batched } from "../_shared/stores";

const logger = new Logger("PluginHub");

export type Section = "inspect" | "hide" | "fake" | "tools" | "sync";

export interface Entry {
    /** The plugin's name, as Vencord knows it */
    plugin: string;
    label: string;
    icon: IconComponent;
    section: Section;
    /** How to use it, or what it does where there is nothing to do, in one line */
    how: string;
}

/** Every one of these plugins, in the order the right-click menus have them */
export const ENTRIES: Entry[] = [
    { plugin: "InspectMessages", label: "Inspect Messages", icon: InspectIcon, section: "inspect", how: "Right-click a message to change it" },
    { plugin: "InspectProfiles", label: "Inspect Profiles", icon: ProfileIcon, section: "inspect", how: "Right-click someone to change their profile" },
    { plugin: "HideMessages", label: "Hide Messages", icon: ChatOffIcon, section: "hide", how: "Right-click a message or chat to hide it" },
    { plugin: "HideDMs", label: "Hide DMs", icon: MailOffIcon, section: "hide", how: "Right-click a DM to hide it" },
    { plugin: "HideFriends", label: "Hide Friends", icon: PersonOffIcon, section: "hide", how: "Right-click a friend or request to hide it" },
    { plugin: "HideServers", label: "Hide Servers", icon: ServerOffIcon, section: "hide", how: "Right-click a server or channel to hide it" },
    { plugin: "HideCall", label: "Hide Call", icon: PhoneOffIcon, section: "hide", how: "Right-click the DM you are calling to hide the call" },
    { plugin: "FakeMessages", label: "Fake Messages", icon: ChatAddIcon, section: "fake", how: "Right-click a message or chat to add one" },
    { plugin: "FakeFriends", label: "Fake Friends", icon: PersonAddIcon, section: "fake", how: "Right-click someone to fake a friend, request or block" },
    { plugin: "FakeCalls", label: "Fake Calls", icon: PhoneIcon, section: "fake", how: "Right-click a message or DM to add one" },
    { plugin: "FakeTime", label: "Fake Time", icon: ClockIcon, section: "fake", how: "Right-click a message or chat to move it in time" },
    { plugin: "FakeNotifications", label: "Fake Notifications", icon: BellIcon, section: "fake", how: "Set the numbers on your request badges" },
    { plugin: "FakeMod", label: "Fake Mod", icon: ShieldIcon, section: "fake", how: "Right-click anyone for moderator options that only look real" },
    { plugin: "Bookmarks", label: "Bookmarks", icon: BookmarkIcon, section: "tools", how: "Right-click someone to bookmark them" },
    { plugin: "QuietDMs", label: "Quiet DMs", icon: MailIcon, section: "tools", how: "Message on the Friends page opens the DM without leaving" },
    { plugin: "CallLength", label: "Call Length", icon: TimerIcon, section: "tools", how: "Shows how long a call has been going" },
    { plugin: "QuickRestart", label: "Quick Restart", icon: BoltIcon, section: "tools", how: "Ctrl+R restarts Discord much faster" },
    { plugin: "Performance", label: "Performance", icon: SpeedIcon, section: "tools", how: "Keeps chats loading past blocked messages" },
    { plugin: "CloudSync", label: "Sync", icon: RefreshIcon, section: "sync", how: "Sync these plugins with your phone" }
];

/**
 * The fake plugins: off to start with, left off by a screen share, and left off by turning all of them
 * on. Making things up is something to choose, not something to come across.
 */
export const FAKES = ENTRIES.filter(entry => entry.section === "fake").map(entry => entry.plugin);

/** Whether a plugin changes what Discord shows, rather than being a tool */
export const isView = (entry: Entry) => entry.section !== "tools" && entry.section !== "sync";

/** What a plugin says about itself, or nothing when it has nothing to say or can't */
function ask<T>(name: string, hook: string): T | undefined {
    try {
        return pluginOf(name)?.[hook]?.();
    } catch (e) {
        logger.error(`Could not ask ${name} for ${hook}`, e);
    }
}

/** How much a plugin hides, changed or made up right now, or a word for one that does not count */
export const statusOf = (name: string) =>
    isOn(name) && ask<boolean>(name, "hubShowing") ? "Showing" : ask<number | string>(name, "hubStatus") || "";

/** What is wrong with a plugin right now, in its own words. Empty when nothing is */
export const problemOf = (name: string) => ask<string>(name, "hubProblem") ?? "";

// Through the global rather than imported: importing the plugin manager from a plugin is a
// circular dependency, and Vencord's own commons dodge it the same way.
const PM = (): any => (window as any).Vencord?.Plugins;

export const pluginOf = (name: string): any => PM()?.plugins?.[name];

/** Those that are here: somebody may have copied in only some of the folders */
export const installed = () => ENTRIES.filter(entry => !!pluginOf(entry.plugin));
export const entryOf = (name: string) => installed().find(entry => entry.plugin === name);

/** Those Vencord has enabled, which can be switched without a reload */
export const usable = () => installed().filter(entry => isEnabled(entry.plugin));

export const isOn = (name: string) => !!pluginOf(name)?.started;

/** Whether Vencord itself has the plugin switched on, on its own Plugins page */
export const isEnabled = (name: string) => !!Settings.plugins[name]?.enabled;

/**
 * Whether turning this on has to wait for Discord to restart.
 *
 * Only true of a plugin that works from inside Discord's own code and was off when Discord
 * loaded: that code can only be changed as it loads. One that was on at the time keeps its
 * changes in place and answers truthfully while stopped, so it switches like any other.
 * A plugin can say for itself with patchesLive; one that does not is asked whether it was
 * enabled at load, never assumed to need a restart just for being stopped.
 */
export function needsRestart(name: string) {
    const plugin = pluginOf(name);
    if (!plugin?.patches?.length || plugin.started) return false;

    try {
        return plugin.patchesLive ? !plugin.patchesLive() : !onAtLoad(name);
    } catch {
        return true;
    }
}

function remember(name: string, off: boolean) {
    const saved = Settings.plugins.PluginHub;
    if (!saved) return;

    const rest = offList().filter(other => other !== name);
    saved.off = off ? [...rest, name] : rest;
}

/**
 * Turn one plugin on or off, without Vencord being told it is off.
 *
 * As far as Vencord is concerned the plugin stays enabled. That matters for the ones that
 * work from inside Discord's own code: those changes can only go in while Discord loads, so
 * a plugin Vencord has down as disabled cannot be switched on later without a restart. Left
 * enabled and merely stopped, everything it needs is already in place and it comes back the
 * moment it is asked to.
 *
 * Stopping is enough to switch it off: each of these plugins puts the real thing back on
 * screen when it stops and keeps what it was holding. Which ones are off is written down
 * here, and they are stopped again every time Discord starts.
 */
export function setOn(name: string, on: boolean): "done" | "restart" | "failed" {
    const manager = PM();
    const plugin = pluginOf(name);
    if (!manager || !plugin) return "failed";

    try {
        // Off in Vencord: switching it on here switches it on there too, so the Plugins page
        // is never a detour. Off is already off.
        if (!isEnabled(name)) {
            if (!on) return "done";
            Settings.plugins[name].enabled = true;
        }

        if (!on) {
            if (plugin.started && !manager.stopPlugin(plugin)) return "failed";

            remember(name, true);
            return "done";
        }

        remember(name, false);
        if (plugin.started) return "done";

        // Only one enabled in Vencord since Discord last loaded gets as far as needing a
        // restart: what it changes inside Discord has not gone in yet.
        const { restartNeeded, failures } = manager.startDependenciesRecursive(plugin);
        if (failures?.length) {
            logger.error(`Could not start what ${name} depends on`, failures);
            return "failed";
        }

        if (restartNeeded || needsRestart(name)) return "restart";

        return manager.startPlugin(plugin) ? "done" : "failed";
    } catch (e) {
        logger.error(`Could not turn ${name} ${on ? "on" : "off"}`, e);
        return "failed";
    }
}

/** Every plugin here back to how it starts: the fake ones off and the rest on. Says which could not be */
export function resetOn(): string[] {
    return usable().filter(entry => setOn(entry.plugin, !FAKES.includes(entry.plugin)) === "failed").map(entry => entry.label);
}

/**
 * Start or stop a plugin without writing down that it was.
 *
 * For holding plugins on for a while and letting go again: what you chose is left exactly as
 * it was, so nothing has to be remembered to put it back.
 */
export function force(name: string, on: boolean): boolean {
    const manager = PM();
    const plugin = pluginOf(name);
    if (!manager || !plugin || !isEnabled(name) || !!plugin.started === on) return false;

    try {
        if (on && needsRestart(name)) return false;
        return !!(on ? manager.startPlugin(plugin) : manager.stopPlugin(plugin));
    } catch (e) {
        logger.error(`Could not ${on ? "start" : "stop"} ${name}`, e);
        return false;
    }
}

/**
 * Stop everything this page has switched off, except for what a share needs on.
 *
 * Run once Vencord has started its plugins. It starts all it has enabled, and only those that ask
 * early() when to start know that they are off.
 */
export function applyOffList(except: string[] = []) {
    const manager = PM();
    if (!manager) return;

    batched(() => {
        for (const name of offList()) {
            const plugin = pluginOf(name);
            if (!plugin?.started || except.includes(name)) continue;

            try {
                manager.stopPlugin(plugin);
            } catch (e) {
                logger.error(`Could not keep ${name} off`, e);
            }
        }
    });
}

/** The plugins that change what Discord shows and are doing so right now */
export const applying = () => usable().filter(entry => isView(entry) && isOn(entry.plugin)).map(entry => entry.plugin);

/** On in Vencord, and waiting for a reload before it can do anything */
export const isWaiting = (name: string) => isEnabled(name) && needsRestart(name) && !offList().includes(name);

/**
 * See the real Discord, or go back to yours. Hands back which plugins were on, for the next time.
 *
 * Those come back then, and not every plugin there is. With none known it is all but the fake ones, or
 * those too when they are the only ones here.
 */
export function flipAll(remembered: string[]): string[] {
    const live = applying();
    if (live.length) {
        batched(() => live.forEach(name => setOn(name, false)));
        return live;
    }

    const views = usable().filter(isView).map(entry => entry.plugin);
    const back = [remembered.filter(name => views.includes(name)), views.filter(name => !FAKES.includes(name)), views].find(list => list.length) ?? [];
    batched(() => back.forEach(name => setOn(name, true)));
    return [];
}
