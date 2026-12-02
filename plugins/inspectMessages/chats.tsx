/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./chats.css";

import { classNameFactory } from "@api/Styles";
import { closeAllModals } from "@utils/modal";
import { ChannelStore, FluxDispatcher, NavigationRouter, useState } from "@webpack/common";
import type { ReactNode } from "react";

import { placeOf } from "./places";

const cl = classNameFactory("vc-chats-");

/**
 * A long list of things done to messages, laid out the way Discord lays out a chat: one block
 * per conversation, the messages in it in order under day headings, and messages one person
 * sent back to back joined under one name. A search, filters and a way to pick many at once
 * keep it usable at a hundred or more.
 *
 * The same file is in each plugin with such a list, so none depends on another.
 */

type IconProps = { height?: number | string; width?: number | string; className?: string; };

const svg = (path: string) => ({ height = 18, width = 18, className }: IconProps) => (
    <svg className={className} height={height} width={width} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d={path} />
    </svg>
);

const ChevronIcon = svg("M5.3 9.3a1 1 0 0 1 1.4 0L12 14.6l5.3-5.3a1 1 0 1 1 1.4 1.4l-6 6a1 1 0 0 1-1.4 0l-6-6a1 1 0 0 1 0-1.4Z");
const SearchIcon = svg("M15.62 17.03a9 9 0 1 1 1.41-1.41l4.68 4.67a1 1 0 0 1-1.42 1.42l-4.67-4.68ZM17 10a7 7 0 1 0-14 0 7 7 0 0 0 14 0Z");
const CheckIcon = svg("M9.2 16.6 4.9 12.3a1 1 0 0 0-1.4 1.4l5 5a1 1 0 0 0 1.4 0l11-11a1 1 0 0 0-1.4-1.4L9.2 16.6Z");

/** Go to a chat, or to one message in it, out of settings */
export const JumpIcon = svg("M15 3a1 1 0 1 0 0 2h2.59l-6.3 6.3a1 1 0 1 0 1.42 1.4L19 6.42V9a1 1 0 1 0 2 0V4a1 1 0 0 0-1-1h-6ZM5 5a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h12a2 2 0 0 0 2-2v-5a1 1 0 1 0-2 0v5H5V7h5a1 1 0 1 0 0-2H5Z");

export function openChat(channelId: string, messageId?: string) {
    const channel: any = ChannelStore.getChannel(channelId);
    closeAllModals();
    // settings open on a layer of their own, over the chats
    FluxDispatcher.dispatch({ type: "LAYER_POP_ALL" });
    NavigationRouter.transitionTo(`/channels/${channel?.guild_id ?? "@me"}/${channelId}${messageId ? "/" + messageId : ""}`);
}

/**
 * In a plugin's own window the list gets a line saying how many there are and a button to the
 * Messages page of Reqord Settings, where it has the whole page. Without Reqord Settings, or
 * while it is hidden for a screen share, the list itself shows here as before.
 */
export function ListOrLink({ plugin, label, children }: { plugin: string; label: string; children: ReactNode; }) {
    const open = (window as any).vcOpenList as ((plugin: string) => void) | undefined;
    if (typeof open !== "function") return <>{children}</>;

    return (
        <div className={cl("link")}>
            <div className={cl("head-text")}>
                <div className={cl("name")}>{label}</div>
                <div className={cl("detail")}>Listed under Reqord Settings, on Messages.</div>
            </div>
            <button type="button" className={cl("link-button")} onClick={() => open(plugin)}>
                Open List
                <JumpIcon height={16} width={16} />
            </button>
        </div>
    );
}

const timeOfDay = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** A day heading, the way Discord writes one in a chat */
function dayOf(at: number) {
    const date = new Date(at);
    const today = new Date();
    const yesterday = new Date(Date.now() - 86400000);
    if (date.toDateString() === today.toDateString()) return "Today";
    if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
    return date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: date.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

/** When something happened, short: "5:11 AM" today, "Mon 5:11 AM" this week, a date before that */
export function shortTime(at: number | undefined) {
    if (!at || isNaN(at)) return "";
    const date = new Date(at);
    const now = new Date();
    if (date.toDateString() === now.toDateString()) return timeOfDay(at);
    if (now.getTime() - at < 6 * 86400000 && now.getTime() > at) return date.toLocaleDateString(undefined, { weekday: "short" }) + " " + timeOfDay(at);
    return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: date.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

export interface ChatEntry {
    /** unique in the list */
    key: string;
    channelId: string;
    /** the words a search should find it by */
    search: string;
    /** when it shows as sent, for its place and its day */
    at?: number;
    /** who sent it, so back-to-back messages from one person join up */
    authorId?: string;
}

/** What one entry shows */
export interface EntryView {
    image?: string | null;
    name: string;
    now?: ReactNode;
    /** what it really says, shown under it while "Show originals" is on */
    was?: ReactNode;
    /** short notes beside the time, such as "time changed" */
    tags?: string[];
    /** its buttons, shown on hover */
    actions?: ReactNode;
}

export interface Filter<T> { label: string; test(item: T): boolean; }
export interface BulkAction<T> { label: string; danger?: boolean; run(items: T[]): void; }

/** Past this many, the list gets a search box and its tools */
const TOOLS_FROM = 6;
/** How many of a chat's newest are shown at first, and how many more each "Show earlier" adds */
const FIRST = 30;
const MORE = 50;
/** Discord joins messages from one person sent this close together */
const JOIN_MS = 7 * 60_000;

function Box({ on }: { on: boolean; }) {
    return <span className={cl("box", on ? "box-on" : "")} aria-hidden="true">{on && <CheckIcon height={14} width={14} />}</span>;
}

export function ChatGroups<T extends ChatEntry>({ items, view, summary, actions, noun, filters = [], bulk = [] }: {
    items: T[];
    view(item: T): EntryView;
    /** what a closed chat says it holds, such as "3 changed" */
    summary(list: T[]): string;
    /** buttons for a whole chat, beside its name */
    actions?(channelId: string, list: T[]): ReactNode;
    /** what the entries are, for the search box: "changed messages" */
    noun: string;
    filters?: Filter<T>[];
    /** what can be done to many picked at once */
    bulk?: BulkAction<T>[];
}) {
    const [query, setQuery] = useState("");
    const [filter, setFilter] = useState(-1);
    const [originals, setOriginals] = useState(false);
    const [picking, setPicking] = useState(false);
    const [picked, setPicked] = useState<string[]>([]);
    const [last, setLast] = useState<string | null>(null);
    const [open, setOpen] = useState<string[]>([]);
    const [shownOf, setShownOf] = useState<Record<string, number>>({});

    // a short list shows what each really says without asking
    const showWas = originals || items.length < TOOLS_FROM;
    const words = query.trim().toLowerCase();
    const test = filters[filter]?.test;

    // chats ordered by their newest entry, entries in each in the order they were sent
    const groups = new Map<string, T[]>();
    for (const item of items) {
        const list = groups.get(item.channelId) ?? [];
        list.push(item);
        groups.set(item.channelId, list);
    }
    const newest = (list: T[]) => Math.max(...list.map(item => item.at ?? 0));

    const shown = [...groups]
        .sort((a, b) => newest(b[1]) - newest(a[1]))
        .map(([channelId, all]) => {
            const place = placeOf(channelId);
            const inName = !!words && place.name.toLowerCase().includes(words);
            const list = all
                .filter(item => (!words || inName || item.search.toLowerCase().includes(words)) && (!test || test(item)))
                .sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
            return { channelId, place, list, all };
        })
        .filter(group => group.list.length);

    const narrowed = !!words || filter !== -1;
    const isOpen = (channelId: string) => narrowed || groups.size === 1 || open.includes(channelId);
    const flip = (channelId: string) => setOpen(was => was.includes(channelId) ? was.filter(id => id !== channelId) : [...was, channelId]);
    const hits = shown.reduce((n, group) => n + group.list.length, 0);

    // every entry on screen, top to bottom, for picking a stretch with Shift
    const order: string[] = [];
    for (const group of shown) if (isOpen(group.channelId)) order.push(...group.list.slice(-(shownOf[group.channelId] ?? FIRST)).map(item => item.key));

    const pick = (key: string, stretch: boolean) => {
        setPicked(was => {
            if (stretch && last && order.includes(last) && order.includes(key)) {
                const [a, b] = [order.indexOf(last), order.indexOf(key)].sort((x, y) => x - y);
                return [...new Set([...was, ...order.slice(a, b + 1)])];
            }
            return was.includes(key) ? was.filter(k => k !== key) : [...was, key];
        });
        setLast(key);
    };
    const pickGroup = (list: T[]) => {
        const keys = list.map(item => item.key);
        const all = keys.every(key => picked.includes(key));
        setPicked(was => all ? was.filter(key => !keys.includes(key)) : [...new Set([...was, ...keys])]);
    };
    const stopPicking = () => { setPicking(false); setPicked([]); setLast(null); };
    const pickedItems = items.filter(item => picked.includes(item.key));

    return (
        <div className={cl("list")}>
            {items.length >= TOOLS_FROM && (
                <>
                    <label className={cl("search")}>
                        <SearchIcon className={cl("search-icon")} height={16} width={16} />
                        <input
                            className={cl("search-input")}
                            value={query}
                            placeholder={`Search ${items.length} ${noun}`}
                            onChange={e => setQuery(e.currentTarget.value)}
                        />
                        {narrowed && <span className={cl("search-count")}>{hits} of {items.length}</span>}
                    </label>

                    <div className={cl("tools")}>
                        <div className={cl("chips")} role="group" aria-label="Show">
                            {[{ label: "All" }, ...filters].map((one, i) => (
                                <button
                                    key={one.label}
                                    type="button"
                                    className={cl("chip", filter === i - 1 ? "chip-on" : "")}
                                    aria-pressed={filter === i - 1}
                                    onClick={() => setFilter(i - 1)}
                                >
                                    {one.label}
                                </button>
                            ))}
                        </div>
                        <div className={cl("chips")}>
                            <button type="button" className={cl("chip", originals ? "chip-on" : "")} aria-pressed={originals} onClick={() => setOriginals(o => !o)}>
                                Show originals
                            </button>
                            {!!bulk.length && (
                                <button type="button" className={cl("chip", picking ? "chip-on" : "")} aria-pressed={picking} onClick={() => picking ? stopPicking() : setPicking(true)}>
                                    Select
                                </button>
                            )}
                        </div>
                    </div>
                </>
            )}

            {!shown.length && <div className={cl("none")}>Nothing matches.</div>}

            {shown.map(({ channelId, place, list, all }) => {
                const opened = isOpen(channelId);
                const limit = shownOf[channelId] ?? FIRST;
                const visible = list.slice(-limit);
                const hidden = list.length - visible.length;
                const groupPicked = picking && list.every(item => picked.includes(item.key));

                let prev: T | null = null;

                return (
                    <div key={channelId} className={cl("chat", opened ? "chat-open" : "")}>
                        <div
                            className={cl("head")}
                            role="button"
                            tabIndex={0}
                            aria-expanded={opened}
                            onClick={() => flip(channelId)}
                            onKeyDown={e => {
                                if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                                    e.preventDefault();
                                    flip(channelId);
                                }
                            }}
                        >
                            {picking && (
                                <span onClick={e => { e.stopPropagation(); pickGroup(list); }}><Box on={groupPicked} /></span>
                            )}
                            {place.image
                                ? <img className={cl("face")} src={place.image} alt="" />
                                : <div className={cl("face", "face-blank")}>{place.name.replace(/^#/, "").slice(0, 1).toUpperCase()}</div>}
                            <div className={cl("head-text")}>
                                <div className={cl("name")}>{place.name}</div>
                                <div className={cl("detail")}>{[summary(all), place.detail].filter(Boolean).join(" · ")}</div>
                            </div>
                            {actions && <div className={cl("actions")} onClick={e => e.stopPropagation()}>{actions(channelId, all)}</div>}
                            <ChevronIcon className={cl("chevron")} />
                        </div>

                        {opened && (
                            <div className={cl("inside")}>
                                {hidden > 0 && (
                                    <button type="button" className={cl("more")} onClick={() => setShownOf(was => ({ ...was, [channelId]: limit + MORE }))}>
                                        Show {Math.min(hidden, MORE)} earlier ({hidden} more)
                                    </button>
                                )}
                                {visible.map(item => {
                                    const at = item.at ?? 0;
                                    const before = prev;
                                    prev = item;
                                    const newDay = !before || dayOf(before.at ?? 0) !== dayOf(at);
                                    const joined = !newDay && !!before && !!item.authorId && before.authorId === item.authorId && at - (before.at ?? 0) < JOIN_MS;
                                    const v = view(item);
                                    const on = picked.includes(item.key);

                                    return (
                                        <div key={item.key}>
                                            {newDay && at > 0 && <div className={cl("day")}><span>{dayOf(at)}</span></div>}
                                            <div
                                                className={cl("item", joined ? "item-joined" : "", picking ? "item-picking" : "", on ? "item-picked" : "")}
                                                onClick={picking ? e => pick(item.key, e.shiftKey) : undefined}
                                            >
                                                {picking && <Box on={on} />}
                                                {joined
                                                    ? <span className={cl("gutter")}>{at ? timeOfDay(at) : ""}</span>
                                                    : v.image
                                                        ? <img className={cl("item-face")} src={v.image} alt="" />
                                                        : <div className={cl("item-face", "face-blank")}>{v.name.slice(0, 1).toUpperCase()}</div>}
                                                <div className={cl("item-text")}>
                                                    {!joined && (
                                                        <div className={cl("item-head")}>
                                                            <span className={cl("item-name")}>{v.name}</span>
                                                            {at > 0 && <span className={cl("item-time")}>{shortTime(at)}</span>}
                                                        </div>
                                                    )}
                                                    <div className={cl("item-now")}>
                                                        {v.now}
                                                        {v.tags?.filter(Boolean).map(tag => <span key={tag} className={cl("tag")}>{tag}</span>)}
                                                    </div>
                                                    {showWas && v.was != null && <div className={cl("item-was")}>{v.was}</div>}
                                                </div>
                                                {!picking && v.actions && <div className={cl("item-actions")}>{v.actions}</div>}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                );
            })}

            {picking && (
                <div className={cl("bar")}>
                    <span className={cl("bar-count")}>{picked.length ? `${picked.length} selected` : "Click messages to select them. Shift-click for a stretch."}</span>
                    {bulk.map(action => (
                        <button
                            key={action.label}
                            type="button"
                            className={cl("bar-button", action.danger ? "bar-danger" : "")}
                            disabled={!picked.length}
                            onClick={() => { action.run(pickedItems); stopPicking(); }}
                        >
                            {action.label}
                        </button>
                    ))}
                    <button type="button" className={cl("bar-button", "bar-quiet")} onClick={stopPicking}>Cancel</button>
                </div>
            )}
        </div>
    );
}
