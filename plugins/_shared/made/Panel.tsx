/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ChatGroups, ChatItem } from "../chats";
import { TrashIcon } from "../icons";
import { useRedraw } from "../ui";
import { plural } from "../words";
import { type Made, type MadeList, showsAt } from "./list";

interface Props<T extends Made> {
    list: MadeList<T>;
    /** What one is: "fake message" */
    noun: string;
    /** The plugin, for its picture */
    art: string;
    /** How to add one, for when there are none */
    how: string;
    /** When one was sent */
    at(one: T): number;
    /** What the list shows of one */
    view(one: T): { text: string; tags?: string[]; };
    /** Open the window one is changed in */
    edit(one: T): void;
    filters?: { label: string; test(one: T): boolean; }[];
}

/** Everything one plugin made up, by chat */
export function MadePanel<T extends Made>({ list, noun, art, how, at, view, edit, filters = [] }: Props<T>) {
    useRedraw(list.onChange);

    const items = list.all().map(list.shown).map(one => ({
        key: `${one.channelId}-${one.id}`,
        channelId: one.channelId,
        messageId: one.id,
        authorId: one.authorId,
        at: showsAt(one, at(one)),
        ...view(one),
        edit: () => edit(one),
        one
    }));

    return (
        <ChatGroups<ChatItem & { one: T; }>
            items={items}
            count={n => plural(n, noun)}
            filters={filters.map(({ label, test }) => ({ label, test: ({ one }) => test(one) }))}
            clear={{ label: "Remove", icon: TrashIcon, text: "They are removed from their chats.", run: gone => list.remove(...gone.map(({ one }) => one)) }}
            empty={{ art, title: `No ${noun}s`, text: how }}
        />
    );
}
