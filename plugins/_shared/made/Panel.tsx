/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useEffect, useState } from "@webpack/common";
import type { ReactNode } from "react";

import { askFirst } from "../ask";
import { type ChatEntry, ChatGroups, JumpIcon, openChat } from "../chats";
import { IconComponent, PencilIcon, TrashIcon } from "../icons";
import { personOf } from "../people";
import { Empty, IconButton, Panel, RoundButton } from "../ui";
import { remember } from "../undo";
import { plural } from "../words";
import { type Made, type MadeList, showsAt } from "./list";

interface Props<T extends Made> {
    list: MadeList<T>;
    /** What one is called: "fake message" */
    noun: string;
    icon: IconComponent;
    /** How to add one, for when there are none */
    how: string;
    /** When one was sent */
    at(one: T): number;
    /** What one shows as, what a search finds it by, and short notes on it */
    view(one: T): { now: ReactNode; words?: string; tags?: string[]; };
    /** Open the window one is changed in */
    edit(one: T): void;
    filters?: { label: string; test(one: T): boolean; }[];
}

interface Item<T> extends ChatEntry { one: T; }

/** Everything one plugin made up, by chat, newest first: who it is from, when, and what it is */
export function MadePanel<T extends Made>({ list, noun, icon: Icon, how, at, view, edit, filters = [] }: Props<T>) {
    const [, redraw] = useState(0);
    useEffect(() => list.onChange(() => redraw(n => n + 1)), []);

    const title = noun[0].toUpperCase() + noun.slice(1);
    const items: Item<T>[] = list.all().map(list.shown).map(one => ({
        key: `${one.channelId}-${one.id}`,
        channelId: one.channelId,
        authorId: one.authorId,
        at: showsAt(one, at(one)),
        search: `${view(one).words ?? ""} ${personOf(one.authorId).name}`,
        one
    }));

    const remove = (gone: Item<T>[]) => remember(`Remove ${gone.length === 1 ? title : title + "s"}`, list.remove(...gone.map(({ one }) => one)));

    return (
        <Panel
            title={title + "s"}
            count={items.length}
            actions={!!items.length && (
                <IconButton icon={TrashIcon} variant="dangerSecondary" onClick={() => askFirst({
                    title: `Remove every ${noun}?`,
                    text: "All of them are gone for good, in every chat.",
                    confirm: "Remove All",
                    run: () => void list.remove(...list.all())
                })}>Remove All</IconButton>
            )}
        >
            {!items.length ? (
                <Empty icon={Icon} title={`No ${noun}s`} text={how} />
            ) : (
                <ChatGroups<Item<T>>
                    items={items}
                    noun={noun + "s"}
                    summary={group => plural(group.length, noun)}
                    actions={(channelId, group) => (
                        <>
                            <RoundButton icon={JumpIcon} label="Open Chat" onClick={() => openChat(channelId)} />
                            <RoundButton icon={TrashIcon} danger label="Remove All Here" onClick={() => remove(group)} />
                        </>
                    )}
                    filters={filters.map(({ label, test }) => ({ label, test: ({ one }) => test(one) }))}
                    bulk={[{ label: "Remove", danger: true, run: remove }]}
                    view={item => {
                        const { name, image } = personOf(item.one.authorId);
                        const { now, tags } = view(item.one);
                        return {
                            name,
                            image,
                            now,
                            tags,
                            actions: (
                                <>
                                    <RoundButton icon={JumpIcon} label="Go to Message" onClick={() => openChat(item.channelId, item.one.id)} />
                                    <RoundButton icon={PencilIcon} label="Edit" onClick={() => edit(item.one)} />
                                    <RoundButton icon={TrashIcon} danger label="Remove" onClick={() => remove([item])} />
                                </>
                            )
                        };
                    }}
                />
            )}
        </Panel>
    );
}
