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
 * A long list of things done to messages, made easy to get around: one row per chat, each
 * opening to what is in it, a search over all of it, and the newest first.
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

/** Go to a chat, or to one message in it, out of settings */
export const JumpIcon = svg("M15 3a1 1 0 1 0 0 2h2.59l-6.3 6.3a1 1 0 1 0 1.42 1.4L19 6.42V9a1 1 0 1 0 2 0V4a1 1 0 0 0-1-1h-6ZM5 5a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h12a2 2 0 0 0 2-2v-5a1 1 0 1 0-2 0v5H5V7h5a1 1 0 1 0 0-2H5Z");

export function openChat(channelId: string, messageId?: string) {
    const channel: any = ChannelStore.getChannel(channelId);
    closeAllModals();
    // settings open on a layer of their own, over the chats
    FluxDispatcher.dispatch({ type: "LAYER_POP_ALL" });
    NavigationRouter.transitionTo(`/channels/${channel?.guild_id ?? "@me"}/${channelId}${messageId ? "/" + messageId : ""}`);
}

/** When something happened, short: "5:11 AM" today, "Mon 5:11 AM" this week, a date before that */
export function shortTime(at: number | undefined) {
    if (!at || isNaN(at)) return "";
    const date = new Date(at);
    const now = new Date();
    const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

    if (date.toDateString() === now.toDateString()) return time;
    if (now.getTime() - at < 6 * 86400000 && now.getTime() > at) return date.toLocaleDateString(undefined, { weekday: "short" }) + " " + time;
    return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: date.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

export interface ChatEntry {
    /** unique in the list */
    key: string;
    channelId: string;
    /** the words a search should find it by */
    search: string;
}

/** Past this many, the list gets a search box */
const SEARCH_FROM = 6;
/** How many of a chat's are shown before "Show more" */
const FIRST = 5;

/**
 * Entries grouped by chat, in the order given (newest first, as callers pass them).
 * One chat opens on its own; with several, they start closed so the page stays short.
 */
export function ChatGroups<T extends ChatEntry>({ items, render, summary, actions, noun }: {
    items: T[];
    render(item: T): ReactNode;
    /** what a closed chat says it holds, such as "3 changed" */
    summary(list: T[]): string;
    /** buttons for a whole chat, beside its name */
    actions?(channelId: string, list: T[]): ReactNode;
    /** what the entries are, for the search box: "changed messages" */
    noun: string;
}) {
    const [query, setQuery] = useState("");
    const [open, setOpen] = useState<string[]>([]);
    const [more, setMore] = useState<string[]>([]);

    const words = query.trim().toLowerCase();
    const groups = new Map<string, T[]>();
    for (const item of items) {
        const list = groups.get(item.channelId) ?? [];
        list.push(item);
        groups.set(item.channelId, list);
    }

    const shown = [...groups].map(([channelId, list]) => {
        const place = placeOf(channelId);
        if (!words) return { channelId, place, list, all: list };
        const inName = place.name.toLowerCase().includes(words);
        return { channelId, place, list: inName ? list : list.filter(item => item.search.toLowerCase().includes(words)), all: list };
    }).filter(group => group.list.length);

    const isOpen = (channelId: string) => !!words || groups.size === 1 || open.includes(channelId);
    const flip = (channelId: string) => setOpen(was => was.includes(channelId) ? was.filter(id => id !== channelId) : [...was, channelId]);
    const hits = shown.reduce((n, group) => n + group.list.length, 0);

    return (
        <div className={cl("list")}>
            {items.length >= SEARCH_FROM && (
                <label className={cl("search")}>
                    <SearchIcon className={cl("search-icon")} height={16} width={16} />
                    <input
                        className={cl("search-input")}
                        value={query}
                        placeholder={`Search ${items.length} ${noun}`}
                        onChange={e => setQuery(e.currentTarget.value)}
                    />
                    {words && <span className={cl("search-count")}>{hits} found</span>}
                </label>
            )}

            {!shown.length && <div className={cl("none")}>Nothing matches "{query.trim()}".</div>}

            {shown.map(({ channelId, place, list, all }) => {
                const opened = isOpen(channelId);
                const full = more.includes(channelId);
                const visible = full || list.length <= FIRST + 1 ? list : list.slice(0, FIRST);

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
                                {visible.map(item => <div key={item.key}>{render(item)}</div>)}
                                {visible.length < list.length && (
                                    <button type="button" className={cl("more")} onClick={() => setMore(was => [...was, channelId])}>
                                        Show {list.length - visible.length} more
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
}

/** One entry inside a chat: who, when, what it says now, what it really says, and its buttons */
export function ChatItem({ image, name, time, now, was, tags, children }: {
    image?: string | null;
    name: string;
    time?: string;
    now?: ReactNode;
    /** shown struck through under it, when different */
    was?: ReactNode;
    tags?: string[];
    /** its buttons, shown on hover */
    children?: ReactNode;
}) {
    return (
        <div className={cl("item")}>
            {image ? <img className={cl("item-face")} src={image} alt="" /> : <div className={cl("item-face", "face-blank")}>{name.slice(0, 1).toUpperCase()}</div>}
            <div className={cl("item-text")}>
                <div className={cl("item-head")}>
                    <span className={cl("item-name")}>{name}</span>
                    {time && <span className={cl("item-time")}>{time}</span>}
                    {tags?.filter(Boolean).map(tag => <span key={tag} className={cl("tag")}>{tag}</span>)}
                </div>
                {now != null && <div className={cl("item-now")}>{now}</div>}
                {was != null && <div className={cl("item-was")}>{was}</div>}
            </div>
            {children && <div className={cl("item-actions")}>{children}</div>}
        </div>
    );
}
