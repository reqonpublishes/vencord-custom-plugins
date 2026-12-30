/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";
import { UserStore } from "@webpack/common";

import { CHANGED, once } from "../answers";
import { listen } from "../events";
import { noteFake } from "../guard";
import { saved } from "../saved";
import { changed, movedBy, type Part, problemOf, takePart } from "../shown";
import { compareIds } from "../snowflake";
import { type Changes, changesOn, dropChanges, makes, tellMade } from ".";
import { recordOf } from "./records";

/** Something made up in a chat */
export interface Made {
    /** Says where in its chat it goes, as with any message */
    id: string;
    channelId: string;
    /** Who it is from */
    authorId: string;
    /** What you reacted to it with */
    reactions?: { emoji: { id: string | null; name: string; animated?: boolean; }; type: number; }[];
}

interface Options<T extends Made> {
    plugin: string;
    /** What it is saved under */
    key: string;
    /** Whether it is kept on disk at all: "Keep after restart" */
    keeps(): boolean;
    /** One of them the way Discord's server would send it */
    raw(one: T): any;
    /** Open the window one is changed in */
    edit(one: T): void;
    /** One of them with these changes on it */
    changed(one: T, changes: Changes): T;
    /** Another one in the same chat, once one made way for this. Nothing when that makes no difference to it */
    follows?(other: T, was: T, one: T): T | undefined;
    /** What else it has to say about messages */
    part?: Omit<Part, "plugin" | "adds">;
}

/**
 * Everything one plugin made up, by chat. It is kept on disk and shows in its place among the real
 * messages. Discord's own list of them never has any of it, and nothing of it is sent to Discord.
 */
export function madeList<T extends Made>({ plugin, key, keeps, raw, edit, changed: withChanges, follows, part: more }: Options<T>) {
    const logger = new Logger(plugin);

    /** Oldest first in each chat */
    let chats = new Map<string, T[]>();

    const listeners = new Set<() => void>();

    const inChat = (channelId: string): T[] => chats.get(channelId) ?? [];
    const find = (channelId: string, id: string) => inChat(channelId).find(one => one.id === id);
    const all = () => [...chats.values()].flat();
    const count = () => all().length;

    /** One the way it shows, with what Inspect Messages shows otherwise on it */
    function shown(one: T): T {
        const changes = changesOn(one.id);
        return changes ? withChanges(one, changes) : one;
    }

    const sorted = (list: T[]) => list.sort((a, b) => compareIds(a.id, b.id));

    function tell() {
        changed();
        for (const run of [...listeners]) run();
    }

    const disk = saved<[string, T[]][] | Record<string, T[]>>({
        key,
        logger,
        keeps,
        take(stored) {
            // The phone writes it as an object
            for (const [channelId, list] of Array.isArray(stored) ? stored : Object.entries(stored)) {
                if (!Array.isArray(list)) continue;

                // One added while this was being read stays
                const mine = inChat(channelId);
                const both = [...list.filter(one => one?.id && !mine.some(({ id }) => id === one.id)), ...mine];
                if (both.length) chats.set(channelId, sorted(both));
            }
            tell();
        },
        current: () => [...chats],
        clear: () => void (chats = new Map())
    });

    // ---------------------------------------------------------------- showing them

    const made = once((one: T, _author: any) => {
        // Nothing gets on screen without coming through here, so none of it can be sent before this
        noteFake(one.id, () => void remove(one));

        let record = recordOf(raw(one));
        for (const { emoji, type } of one.reactions ?? []) record = record.addReaction(emoji, true, { colors: [], reactionType: type });
        return record;
    });

    const broken = new WeakSet<T>();

    /** These as Discord's own kind of message. One that can't be made is left out, and the others are there */
    const records = (list: T[]): any[] => list.flatMap(one => {
        try {
            return [made(one, UserStore.getUser(one.authorId))];
        } catch (e) {
            if (!broken.has(one)) logger.error(`Could not show ${one.id}`, e);
            broken.add(one);
            return [];
        }
    });

    const part: Part = { plugin, adds: channelId => records(inChat(channelId)), ...more };

    /** Discord shows a reaction of yours right away, and only then asks its server */
    function react({ type, channelId, messageId, userId, emoji, reactionType = 0 }: any) {
        const one = find(channelId, messageId);
        if (!one || userId !== UserStore.getCurrentUser()?.id) return;

        const reactions = (one.reactions ?? []).filter(other => (other.emoji.id ?? other.emoji.name) !== (emoji.id ?? emoji.name));
        if (type === "MESSAGE_REACTION_ADD") reactions.push({ emoji, type: reactionType });
        change([withOne({ ...one, reactions: reactions.length ? reactions : undefined })]);
    }

    let undoStart: (() => void)[] = [];

    async function start() {
        undoStart = [takePart(part), listen("MESSAGE_REACTION_ADD", react), listen("MESSAGE_REACTION_REMOVE", react)];
        await disk.load();
    }

    /** Off the screen, still on the list */
    function stop() {
        for (const undo of undoStart) undo();
        undoStart = [];
    }

    // ---------------------------------------------------------------- changing them

    interface Change { channelId: string; id: string; to?: T; }

    /** Put some in, or take them out. Hand back how to undo exactly that */
    function change(what: Change[]): () => void {
        const before = what.map(({ channelId, id }): Change => ({ channelId, id, to: find(channelId, id) }));

        for (const { channelId, id, to } of what) {
            const list = inChat(channelId).filter(one => one.id !== id);
            if (to) list.push(to);

            if (list.length) chats.set(channelId, sorted(list));
            else chats.delete(channelId);
        }

        disk.save();
        tell();
        return () => void change(before);
    }

    const without = ({ channelId, id }: T): Change => ({ channelId, id });
    const withOne = (one: T): Change => ({ channelId: one.channelId, id: one.id, to: one });

    function add(one: T) {
        const undo = change([withOne(one)]);
        tellMade(one.channelId, one.id);
        return undo;
    }

    const remove = (...gone: T[]) => change(gone.map(without));

    /** Another one in the place of one, or somewhere else when it has another id. It has all there is on it */
    function replace(was: T, one: T) {
        const undoDrop = dropChanges(was.id);
        const others = inChat(one.channelId).filter(({ id }) => id !== was.id).flatMap(other => follows?.(other, was, one) ?? []);
        const undo = change([...was.id === one.id ? [] : [without(was)], ...[one, ...others].map(withOne)]);
        if (was.id !== one.id) tellMade(one.channelId, one.id);

        return () => {
            undo();
            undoDrop?.();
        };
    }

    makes({
        has: (channelId, id) => !!find(channelId, id),
        edit: (channelId, id) => edit(find(channelId, id)!)
    });

    // Read whether the plugin is on or not: the settings page lists them
    setTimeout(() => void disk.load(), 0);

    return {
        add,
        remove,
        replace,
        find,
        shown,
        inChat,
        all,
        count,
        records,

        /** Told whenever there are more, less or others. Hand back what this gives to stop */
        onChange(run: () => void) {
            listeners.add(run);
            return () => void listeners.delete(run);
        },

        start,
        stop,
        load: disk.load,

        /** What is saved was replaced, by a sync from the cloud */
        reload() {
            disk.invalidate();
            void disk.load().then(tell);
        },

        /** "Keep after restart" was switched on or off */
        keep: disk.keep,

        /** What is wrong right now, for Reqord Settings. Empty when nothing is */
        problem: () => disk.problem() || problemOf(part) || (all().some(one => broken.has(one)) ? CHANGED : "")
    };
}

export type MadeList<T extends Made> = ReturnType<typeof madeList<T>>;

/** When one shows as sent, when it was really sent at this moment. A chat that is moved in time shows another */
export const showsAt = ({ channelId, id }: Made, at: number) => at + movedBy(channelId, id);
