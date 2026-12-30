/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./sides.css";

import { useState } from "@webpack/common";
import type { DragEvent, ReactNode } from "react";

import { cl } from "./classes";
import { EyeIcon, EyeOffIcon } from "./icons";
import { Clear, ClearButton, Item, SearchField } from "./Listed";
import { Button } from "./native";
import { Face, Hint } from "./ui";
import { remember } from "./undo";

/** What a Hide plugin's window is made of: your own list, and next to it what is hidden from it */
interface SidesProps<T extends Item> {
    shown: T[];
    hidden: T[];
    /** Each hands back how to undo it */
    hide(items: T[]): () => void;
    /** Everything but what you are looking at */
    hideAll(): () => void;
    unhide: Clear<T>;
}

/** One line of either list. A click or a drag takes it to the other one */
function Line({ item, away, moved, onMove, onDrag }: { item: Item; away?: boolean; moved: boolean; onMove(): void; onDrag(id: string | null): void; }) {
    const { id, name, detail, image, icon, square } = item;
    const Icon = away ? EyeIcon : EyeOffIcon;

    return (
        <button
            type="button"
            draggable
            aria-label={`${away ? "Unhide" : "Hide"} ${name}`}
            className={cl("side-line", moved ? "side-moved" : "")}
            onClick={onMove}
            onDragStart={event => {
                event.dataTransfer.setData("text/plain", name);
                event.dataTransfer.effectAllowed = "move";
                onDrag(id);
            }}
            onDragEnd={() => onDrag(null)}
        >
            <Face name={name} image={image} icon={icon} square={square} />
            <span className={cl("row-text")}>
                <span className={cl("row-name")}>{name}</span>
                {detail && <span className={cl("row-detail")}>{detail}</span>}
            </span>
            <span className={cl("side-eye")}><Icon size="sm" /></span>
        </button>
    );
}

function Side({ title, count, action, away, takes, onDrop, empty, children }: {
    title: string;
    count: number;
    action: ReactNode;
    away?: boolean;
    /** What is being dragged can be let go of here */
    takes: boolean;
    onDrop(): void;
    empty: string;
    children: ReactNode[];
}) {
    const [over, setOver] = useState(false);

    return (
        <section
            aria-label={title}
            className={cl("side", away ? "side-away" : "", takes ? "side-takes" : "", takes && over ? "side-over" : "")}
            onDragOver={(event: DragEvent) => {
                if (!takes) return;
                event.preventDefault();
                setOver(true);
            }}
            onDragLeave={event => !event.currentTarget.contains(event.relatedTarget as Node) && setOver(false)}
            onDrop={event => {
                if (!takes) return;
                event.preventDefault();
                setOver(false);
                onDrop();
            }}
        >
            <div className={cl("side-head")}>
                <h3 className={cl("title")}>{title} <span className={cl("side-count")}>{count}</span></h3>
                {action}
            </div>
            <div className={cl("side-list")}>
                {children.length ? children : <div className={cl("side-empty")}><Hint>{empty}</Hint></div>}
            </div>
        </section>
    );
}

export function Sides<T extends Item>({ shown, hidden, hide, hideAll, unhide }: SidesProps<T>) {
    const [query, setQuery] = useState("");
    const [dragged, setDragged] = useState<string | null>(null);
    /** Whichever went across last, to slide in on the other side */
    const [moved, setMoved] = useState("");

    const words = query.trim().toLowerCase();
    const fits = ({ name, detail }: Item) => `${name} ${typeof detail === "string" ? detail : ""}`.toLowerCase().includes(words);
    const left = words ? shown.filter(fits) : shown;
    const right = words ? hidden.filter(fits) : hidden;

    const put = (item: T, away: boolean) => {
        setMoved(item.id);
        setDragged(null);
        remember(`${away ? "Hide" : "Unhide"} ${item.name}`, away ? hide([item]) : unhide.run([item]));
    };
    const from = (list: T[]) => list.find(({ id }) => id === dragged);
    const lines = (list: T[], away: boolean) => list.map(item =>
        <Line key={item.id} item={item} away={away} moved={item.id === moved} onMove={() => put(item, !away)} onDrag={setDragged} />);

    const [toHide, toShow] = [from(shown), from(hidden)];
    const none = words ? "No results" : "";

    return (
        <div className={cl("sides-window")}>
            <SearchField value={query} onChange={setQuery} />
            <div className={cl("sides")}>
                <Side
                    title="Shown"
                    count={left.length}
                    takes={!!toShow}
                    onDrop={() => toShow && put(toShow, false)}
                    empty={none || "Everything is hidden"}
                    action={<Button text={words ? `Hide ${left.length}` : "Hide All"} disabled={!left.length} onClick={() => remember("Hide All", words ? hide(left) : hideAll())} />}
                >
                    {lines(left, false)}
                </Side>
                <Side
                    away
                    title="Hidden"
                    count={right.length}
                    takes={!!toHide}
                    onDrop={() => toHide && put(toHide, true)}
                    empty={none || "Nothing hidden"}
                    action={<ClearButton items={right} narrowed={!!words} clear={unhide} />}
                >
                    {lines(right, true)}
                </Side>
            </div>
        </div>
    );
}
