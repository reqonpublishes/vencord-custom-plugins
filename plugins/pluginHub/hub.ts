/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Settings } from "@api/Settings";
import { Logger } from "@utils/Logger";
import { Flux } from "@webpack/common";

import {
    BellIcon, BoltIcon, BookmarkIcon, ChatAddIcon, ChatOffIcon, ClockIcon, CloudIcon, IconComponent, InspectIcon, MailOffIcon, MasksIcon, PersonAddIcon, PersonOffIcon, PhoneAddIcon, ServerIcon, ShieldIcon, SpeedIcon, TimerIcon
} from "./icons";

const logger = new Logger("PluginHub");

export type Section = "hide" | "inspect" | "fake" | "tools" | "sync";

export interface Entry {
    /** the plugin's name, as Vencord knows it */
    plugin: string;
    /** the same name, written for reading */
    label: string;
    icon: IconComponent;
    section: Section;
    /** what the plugin is for, shown while it has nothing of its own to report */
    about: string;
    /** a small fix or extra: listed under Tweaks, folded away, rather than as a row of its own */
    tweak?: boolean;
}

export const SECTIONS: { id: Section; title: string; }[] = [
    { id: "inspect", title: "Inspect" },
    { id: "hide", title: "Hide" },
    { id: "fake", title: "Fake" },
    { id: "tools", title: "Tools" },
    { id: "sync", title: "Sync" }
];

/**
 * Every plugin this page looks after, in the order the right-click menus use.
 *
 * Inspect, Hide and Fake are the ones that change what Discord shows you - and so the ones the
 * switch at the top is about. Turning one off puts the real thing back on screen and keeps
 * everything it was holding, which is what makes it a switch rather than a reset.
 */
export const ENTRIES: Entry[] = [
    { plugin: "InspectMessages", label: "Inspect Messages", icon: InspectIcon, section: "inspect", about: "Change what a message says and when it was sent" },
    { plugin: "InspectProfiles", label: "Inspect Profiles", icon: MasksIcon, section: "inspect", about: "Change how any profile looks, or steal one and wear it" },
    { plugin: "HideMessages", label: "Hide Messages", icon: ChatOffIcon, section: "hide", about: "Hide messages, a stretch of them, or a whole chat" },
    { plugin: "HideDMs", label: "Hide DMs", icon: MailOffIcon, section: "hide", about: "Hide conversations from your DM list" },
    { plugin: "HideFriends", label: "Hide Friends", icon: PersonOffIcon, section: "hide", about: "Hide friends and friend requests" },
    { plugin: "HideServers", label: "Hide Servers", icon: ServerIcon, section: "hide", about: "Hide servers and channels from your lists" },
    { plugin: "HideCall", label: "Hide Call", icon: PhoneAddIcon, section: "hide", about: "Hide the call you are in, for screenshots" },
    { plugin: "FakeMessages", label: "Fake Messages", icon: ChatAddIcon, section: "fake", about: "Add messages nobody sent" },
    { plugin: "FakeFriends", label: "Fake Friends", icon: PersonAddIcon, section: "fake", about: "Add friends, requests and blocks that are not real" },
    { plugin: "FakeCalls", label: "Fake Calls", icon: PhoneAddIcon, section: "fake", about: "Add calls that never happened" },
    { plugin: "FakeTime", label: "Fake Time", icon: ClockIcon, section: "fake", about: "Move a conversation, or part of one, to another time" },
    { plugin: "FakeNotifications", label: "Fake Notifications", icon: BellIcon, section: "fake", about: "Set the numbers on your request badges" },
    { plugin: "FakeMod", label: "Fake Mod", icon: ShieldIcon, section: "fake", about: "Add moderator tools that only look real" },
    { plugin: "Bookmarks", label: "Bookmarks", icon: BookmarkIcon, section: "tools", about: "Bookmark profiles and find them again from Friends" },
    { plugin: "QuickRestart", label: "Quick Restart", icon: BoltIcon, section: "tools", about: "Ctrl+R restarts Discord about five times faster", tweak: true },
    { plugin: "Performance", label: "Performance", icon: SpeedIcon, section: "tools", about: "Fixes the places Discord gets slow or stuck", tweak: true },
    { plugin: "CallLength", label: "Call Length", icon: TimerIcon, section: "tools", about: "A call timer that counts the whole call and keeps counting through restarts", tweak: true },
    { plugin: "CloudSync", label: "Cloud Sync", icon: CloudIcon, section: "sync", about: "Sync these plugins with your phone using one private code" }
];

/**
 * The fake plugins: off to start with, left off by a screen share, and left off by Turn On when
 * it has nothing to bring back. Making things up is something to choose, not something to come
 * across - and Vencord still has them enabled, so switching one on here needs no reload.
 */
export const FAKES = ENTRIES.filter(entry => entry.section === "fake").map(entry => entry.plugin);

/** Whether a plugin changes what Discord shows, rather than being a tool */
export const isView = (entry: Entry) => entry.section !== "tools" && entry.section !== "sync";

/**
 * What a plugin has to say for itself right now - how much it is hiding or faking.
 *
 * Asked of the plugin rather than worked out here, so this page does not have to know how
 * any of them keep their lists.
 */
export function summaryOf(entry: Entry): string {
    try {
        if (pluginOf(entry.plugin)?.started && pluginOf(entry.plugin)?.hubShowing?.()) return "Showing them for now";
        return pluginOf(entry.plugin)?.hubSummary?.() || "";
    } catch {
        return "";
    }
}

/** What is wrong with a plugin right now, in its own words. Empty when nothing is */
export function problemOf(name: string): string {
    try {
        return pluginOf(name)?.hubProblem?.() || "";
    } catch (e) {
        logger.error(`Could not ask ${name} how it is`, e);
        return "";
    }
}

// Through the global rather than imported: importing the plugin manager from a plugin is a
// circular dependency, and Vencord's own commons dodge it the same way.
const PM = (): any => (window as any).Vencord?.Plugins;

export const pluginOf = (name: string): any => PM()?.plugins?.[name];

/** Installed at all - somebody may have copied in only some of the folders */
export const installed = () => ENTRIES.filter(entry => !!pluginOf(entry.plugin));

/** Installed and enabled in Vencord - the ones this page can actually switch */
export const usable = () => installed().filter(entry => isEnabled(entry.plugin));

export const isOn = (name: string) => !!pluginOf(name)?.started;

/**
 * Whether Vencord itself has the plugin switched on, on its own Plugins page.
 *
 * That page decides whether a plugin exists at all as far as this one is concerned. One that
 * is disabled there is shown greyed out and left alone: this page pauses and resumes plugins,
 * it does not install them.
 */
export const isEnabled = (name: string) => !!Settings.plugins[name]?.enabled;

/**
 * The plugins Vencord had enabled when Discord loaded, which are the ones whose patches went
 * in. Read once, as this file loads, before anything here can switch one on or off.
 */
const enabledAtLoad = new Set(Object.keys(Settings.plugins).filter(name => Settings.plugins[name]?.enabled));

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
        return plugin.patchesLive ? !plugin.patchesLive() : !enabledAtLoad.has(name);
    } catch {
        return true;
    }
}

/** The plugins switched off from this page. Kept across restarts, which is the point of it */
const offList = (): string[] => {
    const held = Settings.plugins.PluginHub?.off;
    return Array.isArray(held) ? held : [];
};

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
 * Stop everything this page has switched off.
 *
 * Run once Discord has started its plugins: Vencord starts all the enabled ones, which
 * includes the ones only this page thinks are off.
 */
export function applyOffList() {
    const manager = PM();
    if (!manager) return;

    batched(() => {
        for (const name of offList()) {
            const plugin = pluginOf(name);
            if (!plugin?.started) continue;

            try {
                manager.stopPlugin(plugin);
            } catch (e) {
                logger.error(`Could not keep ${name} off`, e);
            }
        }
    });
}

/** Several plugins switched together are one redraw of Discord, not one each */
function batched(run: () => void) {
    const emitter = (Flux as any)?.Emitter;
    if (typeof emitter?.batched === "function") emitter.batched(run);
    else run();
}

/** The plugins that change what Discord shows and are doing so right now */
export const applying = () => usable().filter(entry => isView(entry) && isOn(entry.plugin)).map(entry => entry.plugin);

/**
 * See the real Discord, or go back to yours.
 *
 * Which plugins were on is written down before they go off, so coming back brings back those
 * and not every plugin you own. With nothing written down, on means all but the fake ones -
 * or those too, when they are the only ones here.
 */
export function flipAll(remembered: string[]): { on: boolean; changed: number; remember: string[]; restart: boolean; } {
    const live = applying();

    if (live.length) {
        let changed = 0;
        batched(() => {
            for (const name of live) if (setOn(name, false) === "done") changed++;
        });

        return { on: false, changed, remember: live, restart: false };
    }

    const views = usable().filter(isView).map(entry => entry.plugin);
    const back = remembered.filter(name => views.includes(name));
    const real = views.filter(name => !FAKES.includes(name));
    const usual = real.length ? real : views;

    let changed = 0;
    let restart = false;
    batched(() => {
        for (const name of back.length ? back : usual) {
            const result = setOn(name, true);
            if (result === "done") changed++;
            if (result === "restart") restart = true;
        }
    });

    return { on: true, changed, remember: [], restart };
}
