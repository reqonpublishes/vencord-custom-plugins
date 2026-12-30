/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { getUserSetting } from "@api/UserSettings";
import { Logger } from "@utils/Logger";

import { answersFor, truly } from "../_shared/answers";
import { myId } from "../_shared/people";
import { say } from "../_shared/say";
import { hasStarted, onceStarted, redraw } from "../_shared/stores";
import { changes, CustomStatus, lookFor, NOTHING } from "./store";

const logger = new Logger("InspectProfiles");

/**
 * Status, custom status, what someone is doing, their recent activity and their board - the parts
 * of a profile that live outside the profile itself.
 *
 * The online status and activities come from the presence store, the board from the profile
 * store's widgets, and your own custom status from your account settings (measured: the bubble
 * on your own profile reads the setting, not your presence). Each is answered here for anybody
 * who has been changed, and left exactly as Discord has it for everybody else.
 */

const answers = answersFor("InspectProfiles");
export const { problem } = answers;

let running = false;

export const realActivities = (id: string): any[] => truly("PresenceStore", "getActivities", id) ?? [];
export const realStatus = (id: string): string => truly("PresenceStore", "getStatus", id) ?? "offline";
export const realWidgets = (id: string): any[] | undefined => truly("UserProfileStore", "getWidgets", id);
/** Recent activity on a profile: the games somebody played lately, with their streaks */
export const realOutbox = (id: string): any => truly("ContentInventoryOutboxStore", "getUserOutbox", id);

const emojiOf = (emoji: CustomStatus["emoji"]) =>
    !emoji ? undefined : typeof emoji === "string" ? { name: emoji } : emoji;

/** A custom status as a presence carries it */
function customActivity(status: CustomStatus) {
    return {
        type: 4,
        name: "Custom Status",
        id: "custom",
        state: status.text || undefined,
        emoji: emojiOf(status.emoji),
        created_at: String(Date.now()),
    };
}

/**
 * One list per person, kept until either their real activities or the look change.
 *
 * Activities are read on every redraw of anything showing a person; a fresh array each time is
 * a new identity each time, and everything comparing old to new would redraw forever.
 */
const lists = new Map<string, { from: any; version: number; until: number; list: any[]; }>();

/**
 * A copied song, still playing.
 *
 * An activity carries when it started and when it ends, so a song copied a few minutes ago
 * sits at its last second, finished. Once its end has passed it starts again, as many times
 * as it takes to be playing now - in step with where the original would be. Anything without
 * an end, like the time spent in a game, is left to count up as it does.
 */
function replay(activity: any, now: number): { activity: any; until: number; } {
    const start = Number(activity?.timestamps?.start);
    const end = Number(activity?.timestamps?.end);
    if (!start || !end || end <= start) return { activity, until: Infinity };
    if (now < end) return { activity, until: end };

    const length = end - start;
    const from = now - ((now - start) % length);
    return { activity: { ...activity, timestamps: { ...activity.timestamps, start: from, end: from + length } }, until: from + length };
}

function activitiesFor(id: string, actual: any[]): any[] {
    if (!running) return actual;
    const look = lookFor(id);
    if (!look || (look.customStatus === undefined && look.activities === undefined)) return actual;

    const now = Date.now();
    const held = lists.get(id);
    if (held && held.from === actual && held.version === changes() && now < held.until) return held.list;

    const realCustom = (actual ?? []).filter(a => a?.type === 4);
    const realOther = (actual ?? []).filter(a => a?.type !== 4);
    const custom = look.customStatus === undefined ? realCustom
        : look.customStatus === NOTHING ? [] : [customActivity(look.customStatus)];

    let until = Infinity;
    const other = look.activities === undefined ? realOther : look.activities.map(a => {
        const playing = replay(a, now);
        until = Math.min(until, playing.until);
        return playing.activity;
    });

    const list = [...custom, ...other];
    lists.set(id, { from: actual, version: changes(), until, list });
    return list;
}

/**
 * The Recent activity entry Discord shows beside a game being played - where "Trending" and
 * streaks come from. Matched the way Discord matches it: the same game, by its app or its name.
 */
function matchingEntry(id: string, activity: any) {
    if (activity?.type !== 0) return undefined;
    const entries: any[] = outboxFor(id, realOutbox(id))?.entries ?? [];
    return entries.find(entry => {
        const extra = entry?.extra;
        if (!extra) return false;
        if (activity.application_id != null && activity.application_id === extra.application_id) return true;
        return activity.name === (extra.game_name ?? extra.activity_name);
    });
}

/** Recent activity, kept per person for the same reason as the activities */
const outboxes = new Map<string, { from: any; version: number; box: any; }>();

function outboxFor(id: string, actual: any) {
    if (!running) return actual;
    const entries = lookFor(id)?.recentActivity;
    if (entries === undefined) return actual;

    const held = outboxes.get(id);
    if (held && held.from === actual && held.version === changes()) return held.box;

    // Each entry names who played. They were somebody else's, so they are made out to whoever wears them.
    const box = {
        ...(actual ?? {}),
        lastFetched: actual?.lastFetched ?? Date.now(),
        entries: entries.map(entry => ({
            ...entry,
            author_id: id,
            participants: (entry.participants ?? []).map((who: string) => who === entry.author_id ? id : who)
        }))
    };
    outboxes.set(id, { from: actual, version: changes(), box });
    return box;
}

function statusFor(id: string, actual: string) {
    if (!running) return actual;
    const status = lookFor(id)?.status;
    if (!status) return actual;
    return status === "invisible" ? "offline" : status;
}

// ---------------------------------------------------------------- your own custom status

let setting: any = null;
let realUpdate: any = null;

/** Your custom status as your settings would hold it, when you are wearing one */
function mySetting(): { active: boolean; value?: any; } {
    const status = lookFor(myId())?.customStatus;
    if (!running || status === undefined) return { active: false };
    if (status === NOTHING) return { active: true, value: undefined };

    const emoji = emojiOf(status.emoji) as any;
    return {
        active: true,
        value: { text: status.text ?? "", emojiId: emoji?.id ?? "0", emojiName: emoji?.name ?? "", expiresAtMs: "0" },
    };
}

function patchSetting() {
    try {
        setting = getUserSetting("status", "customStatus");
    } catch (e) {
        logger.error("Could not reach the custom status setting", e);
        return;
    }
    if (!setting) return;

    // The real one is always asked first, so there are as many hooks in every draw
    const worn = (actual: any) => {
        const mine = mySetting();
        return mine.active ? mine.value : actual;
    };
    answers.changeOn(setting, "getSetting", worn);
    answers.changeOn(setting, "useSetting", worn);

    // Discord's own Set Custom Status box shows whatever the setting says - the fake one, while
    // you are wearing it. Saving that box unchanged would make the fake real, so that one save
    // is refused. Anything you actually type there goes through as normal.
    realUpdate = setting.updateSetting;
    setting.updateSetting = function (next: any, ...rest: any[]) {
        const mine = mySetting();
        const same = mine.active && mine.value && next && (next.text ?? "") === mine.value.text && (next.emojiName ?? "") === mine.value.emojiName;
        if (same) {
            say("Not saved, that is your fake status", "default");
            return Promise.resolve();
        }
        return realUpdate.call(this, next, ...rest);
    };
}

// ---------------------------------------------------------------- on and off

export const redrawPresence = () => redraw("PresenceStore", "ContentInventoryOutboxStore");

export function startPresence() {
    if (running) return;
    running = true;

    const { change } = answers;
    change("PresenceStore", "getStatus", (actual, id) => statusFor(id, actual));
    change("PresenceStore", "getActivities", (actual, id) => activitiesFor(id, actual));
    change("PresenceStore", "getUnfilteredActivities", (actual, id) => activitiesFor(id, actual));
    change("PresenceStore", "getPrimaryActivity", (actual, id) => lookFor(id)?.activities === undefined
        ? actual
        : activitiesFor(id, realActivities(id)).find(a => a?.type !== 4) ?? null);

    change("UserProfileStore", "getWidgets", (actual, id) => lookFor(id)?.widgets ?? actual);

    change("ContentInventoryOutboxStore", "getUserOutbox", (actual, id) => outboxFor(id, actual));
    change("ContentInventoryOutboxStore", "getMatchingOutboxEntry", (actual, query) => lookFor(query?.userId)?.recentActivity === undefined
        ? actual
        : matchingEntry(query.userId, query.activity));
    // A worn list is already here, so the tab never waits for one to show it
    change("ContentInventoryOutboxStore", "isFetchingUserOutbox", (actual, id) => lookFor(id)?.recentActivity === undefined && actual);

    // Vencord finds the setting once Discord has started
    if (hasStarted()) patchSetting();
    else onceStarted(() => running && !setting && patchSetting());

    redrawPresence();
}

export function stopPresence() {
    if (!running) return;
    running = false;

    answers.giveBack();
    if (setting) setting.updateSetting = realUpdate;
    setting = null;

    lists.clear();
    outboxes.clear();
    redrawPresence();
}
