/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Answers, Change } from "../_shared/answers";

/**
 * Every server's channel list, without the hidden channels.
 *
 * Discord keeps an object for each server's list, and that asks its categories which channels to
 * show. Everything goes by what they say: the rows, how far the list scrolls, Alt+Up and Down, and
 * the markers for something new further up or down. So that is the one thing changed. Where a
 * channel belongs is kept elsewhere, and stays right when you move the ones around it.
 */

const CATEGORY = 4;

/** Discord's number for a channel that shows once its category is opened. One you muted is below it */
const SHOWS_WHEN_OPEN = 3;

export function channelLists(answers: Answers, version: () => number, gone: (channelId: string) => boolean) {
    /** Every list Discord asked for, by its server, and what was hidden when it was last worked out */
    const asked = new Map<string, { list: any; at: number; }>();

    /** The kinds of category there are, each with what is changed on it already */
    const changed = new Map<object, Set<string>>();

    const without: Change = function (ids: string[]) {
        if (!ids.some(gone)) return ids;

        // Some servers list their voice channels apart, with the category names in between
        const isName = (id?: string) => this.channels[id!]?.record?.type === CATEGORY;
        return ids
            .filter(id => !gone(id))
            .filter((id, i, kept) => !isName(id) || (i + 1 < kept.length && !isName(kept[i + 1])));
    };

    /** The name of a category stays while it is collapsed, but not when all it has is hidden */
    const staysEmpty: Change = function (stays: boolean) {
        const all: any[] = Object.values(this.channels);
        return stays && (!all.some(one => gone(one.id)) || all.some(one => one.renderLevel >= SHOWS_WHEN_OPEN && !gone(one.id)));
    };

    /** What a category answers comes from its kind, so it is changed there, once for all of that kind */
    function change(category: any, method: string, run: Change) {
        let kind = category;
        while (kind && !Object.prototype.hasOwnProperty.call(kind, method)) kind = Object.getPrototypeOf(kind);

        const here = changed.get(kind) ?? new Set();
        if (here.has(method)) return;

        changed.set(kind, here.add(method));
        answers.changeOn(kind ?? category, method, run);
    }

    function noted(list: any) {
        const before = asked.get(list.id);
        if (before && before.list === list) return before;

        for (const category of [...Object.values(list), ...Object.values(list.categories)] as any[]) {
            if (typeof category?.getShownChannelIds !== "function") continue;

            change(category, "getShownChannelIds", without);
            change(category, "shouldShowEmptyCategory", staysEmpty);
            if (category.getHiddenChannelIds) change(category, "getHiddenChannelIds", without);
        }

        const one = { list, at: -1 };
        asked.set(list.id, one);
        return one;
    }

    const changeAnswer: Change = answer => {
        const list = answer.guildChannels;
        const last = noted(list);

        // It works its rows out once and keeps them, so what it has may be from before
        if (last.at !== version()) {
            last.at = version();
            list.invalidate();
        }

        return { ...answer, guildChannelsVersion: list.version };
    };

    return {
        start() {
            answers.change("ChannelListStore", "getGuild", changeAnswer);
            answers.change("ChannelListStore", "getGuildWithoutChangingGuildActionRows", changeAnswer);
        },
        /** After every answer was given back: they work out their rows again */
        stop() {
            for (const { list } of asked.values()) list.invalidate();
            asked.clear();
            changed.clear();
        }
    };
}
