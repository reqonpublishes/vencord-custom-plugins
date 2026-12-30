/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./pick.css";

import { TextInput, useEffect, UserStore, UserUtils, useState, useStateFromStores } from "@webpack/common";
import type { ReactNode } from "react";

import { cl } from "./classes";
import { CheckIcon, IconComponent, SearchIcon } from "./icons";
import { Hint } from "./ui";

/** Ways to pick something by its picture */

/** Colors that mean something */
export type Tone = "good" | "wait" | "bad" | "info";

// ---------------------------------------------------------------- one of a few

export interface Choice<T extends string = string> {
    id: T;
    label: string;
    icon: IconComponent;
    tone?: Tone;
}

/** An icon on a tile in its color */
export const Mark = ({ icon: Icon, tone, small }: { icon: IconComponent; tone?: Tone; small?: boolean; }) =>
    <span className={cl("mark", tone ? `tone-${tone}` : "", small ? "mark-small" : "")}><Icon size={small ? "xxs" : "md"} /></span>;

/** One out of a few, each a card with its icon */
export function Choices<T extends string>({ label, items, picked, onPick }: { label: string; items: Choice<T>[]; picked: T; onPick(id: NoInfer<T>): void; }) {
    /** The arrow keys go from one to the next, as they do in any group like this */
    const step = (event: any) => {
        const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key as string];
        if (!by) return;

        event.preventDefault();
        const at = (items.findIndex(({ id }) => id === picked) + by + items.length) % items.length;
        onPick(items[at].id);
        event.currentTarget.children[at].focus();
    };

    return (
        <div className={cl("choices")} role="radiogroup" aria-label={label} style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }} onKeyDown={step}>
            {items.map(({ id, label, icon, tone }) => (
                <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={id === picked}
                    tabIndex={id === picked ? 0 : -1}
                    className={cl("choice", id === picked ? "choice-on" : "")}
                    onClick={() => onPick(id)}
                >
                    <Mark icon={icon} tone={tone} />
                    <span>{label}</span>
                </button>
            ))}
        </div>
    );
}

// ---------------------------------------------------------------- somebody or somewhere

export interface FaceItem {
    id: string;
    label: string;
    image?: string | null;
    icon?: IconComponent;
    square?: boolean;
}

/** One line of them */
const FACES = 7;

/** People or places side by side, by their picture. Without `picked` a press does something right away */
export function Faces({ label, items, picked, onPick, empty = "No results" }: { label: string; items: FaceItem[]; picked?: string; onPick(id: string): void; empty?: string; }) {
    return (
        <div className={cl("faces")} role="group" aria-label={label}>
            {!items.length && <Hint>{empty}</Hint>}
            {items.slice(0, FACES).map(({ id, label, image, icon: Icon, square }) => (
                <button
                    key={id}
                    type="button"
                    title={label}
                    aria-pressed={picked === undefined ? undefined : picked === id}
                    className={cl("pick", picked === id ? "pick-on" : "", square ? "pick-square" : "")}
                    onClick={() => onPick(id)}
                >
                    <span className={cl("pick-face")}>
                        {image ? <img src={image} alt="" /> : Icon ? <Icon size="md" /> : (label.replace(/^#/, "")[0] ?? "?").toUpperCase()}
                        {picked === id && <span className={cl("pick-check")}><CheckIcon size="xxs" /></span>}
                    </span>
                    <span className={cl("pick-name")}>{label}</span>
                </button>
            ))}
        </div>
    );
}

/** The same with a search over them. `find` hands back what fits what was typed */
export function SearchFaces({ label, placeholder = "Search", find, onPick, empty }: { label: string; placeholder?: string; find(words: string): FaceItem[]; onPick(id: string): void; empty?: string; }) {
    const [query, setQuery] = useState("");
    const words = query.trim().toLowerCase();

    return (
        <div className={cl("search-faces")}>
            <TextInput {...{ leading: SearchIcon }} clearable placeholder={placeholder} aria-label={label} value={query} onChange={setQuery} />
            <Faces label={label} items={find(words)} empty={words ? "No results" : empty} onPick={id => { onPick(id); setQuery(""); }} />
        </div>
    );
}

// ---------------------------------------------------------------- whoever has an ID

export const isUserId = (text: string) => /^\d{17,20}$/.test(text);

/** Whoever has an ID that is being typed. Null when nobody does. Discord is asked about somebody it does not know yet */
export function useWhoHas(id: string): any {
    const user = useStateFromStores([UserStore], () => UserStore.getUser(id), [id]);
    const [nobodyHas, setNobodyHas] = useState("");

    useEffect(() => {
        if (isUserId(id) && !UserStore.getUser(id)) UserUtils.getUser(id).catch(() => setNobodyHas(id));
    }, [id]);

    return user ?? (id && nobodyHas === id ? null : undefined);
}

/** Somebody, by name or by user ID */
export function PersonPicker({ label, people, picked, onPick, error, onDone, autoFocus }: {
    label: string;
    /** Who there is to pick, for what was typed */
    people(words: string): FaceItem[];
    picked: string;
    onPick(id: string): void;
    error?: ReactNode;
    /** Enter, with somebody picked */
    onDone?(): void;
    autoFocus?: boolean;
}) {
    const [typed, setTyped] = useState("");
    const words = typed.trim().toLowerCase();
    const id = isUserId(words) ? words : "";
    const who = useWhoHas(id);

    // An ID is only ever about one person, so there is nothing to choose
    useEffect(() => void (id && onPick(who ? id : "")), [id, !!who]);

    return (
        <div className={cl("search-faces")}>
            <TextInput
                {...{ leading: SearchIcon }}
                clearable
                autoFocus={autoFocus}
                placeholder="Search by name or user ID"
                aria-label={label}
                value={typed}
                onChange={(text: string) => {
                    setTyped(text);
                    if (id) onPick("");
                }}
                onKeyDown={(event: any) => event.key === "Enter" && onDone?.()}
                error={id && who === null ? "Nobody has this ID" : error as string}
            />
            <Faces label={label} items={people(id || words)} picked={picked} onPick={onPick} empty={id && who === undefined ? "Searching…" : undefined} />
        </div>
    );
}

export const SOMEONE_ELSE: FaceItem = { id: "other", label: "Search", icon: SearchIcon };
