/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./chats.css";

import { useState } from "@webpack/common";

import { cl } from "./classes";
import { GoIcon, IconComponent, PencilIcon } from "./icons";
import { Clear, ClearButton, SearchField } from "./Listed";
import { Chips, IconButton, TextButton } from "./native";
import { personOf } from "./people";
import { openChat, placeOf } from "./places";
import { dayOf, shortTime, timeOfDay } from "./time";
import { Empty, Face, Hint, Row } from "./ui";
import { remember } from "./undo";

/**
 * A list of things in chats, laid out the way Discord lays out a chat: under each chat its messages in
 * their order, with the day above and those one person sent back to back under one name. A search and
 * filters keep it usable at a hundred or more.
 */

export interface ChatItem {
    /** Unique in the list */
    key: string;
    /** Null for one that is about every chat */
    channelId: string | null;
    /** Which message it is, to go to */
    messageId?: string;
    /** Who sent it */
    authorId?: string;
    /** What to call them while Discord does not know them, or what this is when it is no message */
    name?: string;
    icon?: IconComponent;
    /** When it shows as sent */
    at?: number;
    text?: string;
    /** What it really says, for one that shows something else */
    was?: string;
    /** Short notes on it, such as "time changed" */
    tags?: string[];
    /** Open the window it is changed in */
    edit?(): void;
}

interface Filter<T> { label: string; test(item: T): boolean; }

interface ListProps<T> {
    items: T[];
    /** How many there are, in words: "3 fake messages" */
    count(n: number): string;
    filters?: Filter<T>[];
    clear: Clear<T> & { icon: IconComponent; };
    /** What it says without any */
    empty: { icon: IconComponent; title: string; text: string; };
}

/** From this many on, there is a search */
const LONG = 6;
/** How many of a chat's newest are there at first, and how many more with each press */
const FIRST = 30;
const MORE = 50;
/** Discord puts messages from one person under one name when they are sent this close together */
const JOINED = 7 * 60_000;

const ALL = "All";

const authorOf = ({ authorId, name = "Unknown user" }: ChatItem) => authorId ? personOf(authorId, name) : { name, image: null };

/** By chat, the one with the newest first. What is about every chat comes before all of them */
function chatsOf<T extends ChatItem>(items: T[]): [channelId: string | null, list: T[]][] {
    const chats = new Map<string | null, T[]>();
    // Those that are in no place in time come first
    for (const item of [...items].sort((a, b) => (a.at ?? 0) - (b.at ?? 0))) {
        const list = chats.get(item.channelId);
        list ? list.push(item) : chats.set(item.channelId, [item]);
    }

    const newest = ([channelId, list]: [string | null, T[]]) => channelId ? list.at(-1)!.at ?? 0 : Infinity;
    return [...chats].sort((a, b) => newest(b) - newest(a));
}

function Entry<T extends ChatItem>({ item, before, clear }: { item: T; before?: T; clear: ListProps<T>["clear"]; }) {
    const { channelId, messageId, authorId, icon, at, text, was, tags, edit } = item;
    const { name, image } = authorOf(item);

    const newDay = !!at && (!before?.at || dayOf(before.at) !== dayOf(at));
    const joined = !newDay && !!at && !!before?.at && !!authorId && before.authorId === authorId && at - before.at < JOINED;

    return (
        <>
            {newDay && <div className={cl("day")}>{dayOf(at)}</div>}
            <div className={cl("entry", joined ? "entry-joined" : "")}>
                {joined ? <span className={cl("entry-side")}>{timeOfDay(at)}</span> : <Face name={name} image={image} icon={icon} />}

                <div className={cl("entry-text")}>
                    {!joined && (
                        <div className={cl("entry-head")}>
                            <span className={cl("row-name")}>{name}</span>
                            {!!at && <span className={cl("entry-time")}>{shortTime(at)}</span>}
                        </div>
                    )}
                    <div className={cl("entry-now")}>
                        {text}
                        {tags?.map(tag => <span key={tag} className={cl("entry-tag")}>({tag})</span>)}
                    </div>
                    {was && <div className={cl("entry-was")}>{was}</div>}
                </div>

                <div className={cl("entry-buttons")}>
                    {channelId && messageId && <IconButton icon={GoIcon} label="Go to Message" size="xs" onClick={() => openChat(channelId, messageId)} />}
                    {edit && <IconButton icon={PencilIcon} label="Edit" size="xs" onClick={edit} />}
                    <IconButton icon={clear.icon} label={clear.label} size="xs" onClick={() => remember(clear.label, clear.run([item]))} />
                </div>
            </div>
        </>
    );
}

function Chat<T extends ChatItem>({ channelId, list, count, clear, always }: { channelId: string | null; list: T[]; count: string | false; clear: ListProps<T>["clear"]; always: boolean; }) {
    const [open, setOpen] = useState(false);
    const [most, setMost] = useState(FIRST);

    const { name, image, server } = channelId ? placeOf(channelId) : { name: "Every chat" } as ReturnType<typeof placeOf>;
    const visible = list.slice(-most);

    return (
        <div className={cl("chat")}>
            <Row
                name={name}
                image={image}
                detail={[server, count].filter(Boolean).join(" · ")}
                {...!always && { open, onClick: () => setOpen(!open) }}
            >
                {channelId && <IconButton icon={GoIcon} label="Open Chat" onClick={() => openChat(channelId)} />}
                <IconButton icon={clear.icon} label={`${clear.label} All`} onClick={() => remember(`${clear.label} All`, clear.run(list))} />
            </Row>

            {(always || open) && (
                <div className={cl("entries")}>
                    {visible.length < list.length && <TextButton text="Show earlier messages" onClick={() => setMost(most + MORE)} />}
                    {visible.map((item, i) => <Entry key={item.key} item={item} before={visible[i - 1]} clear={clear} />)}
                </div>
            )}
        </div>
    );
}

export function ChatGroups<T extends ChatItem>({ items, count, filters = [], clear, empty }: ListProps<T>) {
    const [query, setQuery] = useState("");
    const [filter, setFilter] = useState(ALL);

    if (!items.length) return <Empty {...empty} />;

    const isLong = items.length >= LONG;
    const words = isLong ? query.trim().toLowerCase() : "";
    // Only those that leave some of them out
    const useful = isLong ? filters.filter(({ test }) => items.some(test) && !items.every(test)) : [];
    const test = useful.find(({ label }) => label === filter)?.test;

    const isFound = (item: T) => [item.text, item.was, authorOf(item).name, item.channelId && placeOf(item.channelId).name]
        .some(says => says?.toLowerCase().includes(words));
    const shown = items.filter(item => (!words || isFound(item)) && (!test || test(item)));
    const narrowed = shown.length < items.length;
    const chats = chatsOf(shown);

    return (
        <div className={cl("chats")}>
            <div className={cl("head")}>
                {isLong
                    ? <SearchField size="sm" value={query} onChange={setQuery} />
                    : <h3 className={cl("title")}>{count(items.length)}</h3>}
                <ClearButton items={shown} narrowed={narrowed} clear={clear} />
            </div>

            {!!useful.length && (
                <Chips<string>
                    label="Show"
                    items={[ALL, ...useful.map(({ label }) => label)].map(label => ({ id: label, label }))}
                    picked={test ? filter : ALL}
                    onPick={setFilter}
                />
            )}

            {!shown.length && <Hint>No results</Hint>}
            {chats.map(([channelId, list]) => (
                <Chat<T>
                    key={channelId}
                    channelId={channelId}
                    list={list}
                    // Not when the title over it has just said so
                    count={(isLong || chats.length > 1) && count(list.length)}
                    clear={clear}
                    always={narrowed || chats.length === 1}
                />
            ))}
        </div>
    );
}
