/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./cards.css";

import { useState } from "@webpack/common";
import type { ReactNode } from "react";

import { askFirst } from "./ask";
import { cl } from "./classes";
import { IconComponent, SearchIcon } from "./icons";
import { Button, IconButton, TextButton, TextInput } from "./native";
import { Face, Hint, Section } from "./ui";
import { remember } from "./undo";

/** What there is to do with anything on a list, with one of them or with many */
export interface Clear<T> {
    /** "Unhide" */
    label: string;
    icon: IconComponent;
    /** What that does, for when it is asked first */
    text: string;
    /** Hands back how to undo it */
    run(items: T[]): () => void;
}

/** Does it with everything the list shows, after asking. `narrowed` is while that is not all there is */
export function ClearButton<T>({ items, narrowed, clear: { label, text, run } }: { items: T[]; narrowed: boolean; clear: Clear<T>; }) {
    const all = `${label} ${narrowed ? items.length : "All"}`;

    return (
        <Button
            text={all}
            disabled={!items.length}
            onClick={() => askFirst({ title: `${all}?`, text, confirm: all, run: () => remember(all, run(items)) })}
        />
    );
}

export const SearchField = ({ value, onChange, ...props }: { value: string; onChange(text: string): void; size?: "sm" | "md"; autoFocus?: boolean; }) =>
    <TextInput {...props} fullWidth clearable leading={SearchIcon} placeholder="Search" aria-label="Search" value={value} onChange={onChange} />;

/** One of a plugin's list */
export interface Item {
    /** Unique in the list */
    id: string;
    name: string;
    detail?: ReactNode;
    image?: string | null;
    icon?: IconComponent;
    square?: boolean;
    /** Over the corner of its picture */
    mark?: ReactNode;
    /** What a click on it opens */
    open?(): void;
    /** What else there is to do with it */
    more?: { text: string; icon: IconComponent; run(): void; };
}

/** Somebody or somewhere as a card, with their own picture out of focus behind them */
export const Card = ({ name, detail, image, icon, square, mark, open, children }: Omit<Item, "id" | "more"> & { children?: ReactNode; }) => (
    <div
        className={cl("card", open ? "card-click" : "")}
        {...open && {
            role: "button",
            tabIndex: 0,
            onClick: open,
            onKeyDown: (event: any) => event.key === "Enter" && event.target === event.currentTarget && open()
        }}
    >
        {image && <img className={cl("card-back")} src={image} alt="" aria-hidden />}
        <div className={cl("card-face")}>
            <Face name={name} image={image} icon={icon} square={square} />
            {mark}
        </div>
        <div className={cl("row-text")}>
            <div className={cl("row-name")}>{name}</div>
            {detail && <div className={cl("row-detail")}>{detail}</div>}
        </div>
        {children && <div className={cl("card-buttons")} onClick={event => event.stopPropagation()}>{children}</div>}
    </div>
);

/** Cards next to each other: the first few, and a way to the rest */
export function Cards({ children, first = 8 }: { children: ReactNode[]; first?: number; }) {
    const [all, setAll] = useState(false);
    const isLong = children.length > first + 1;

    return (
        <>
            <div className={cl("cards")}>{isLong && !all ? children.slice(0, first) : children}</div>
            {isLong && <div className={cl("rest")}><TextButton text={all ? "Show less" : `Show all ${children.length}`} onClick={() => setAll(!all)} /></div>}
        </>
    );
}

/** How many are there at first. A list with more than that can be searched */
const FIRST = 8;

/** What is on a plugin's list, each with a way to take it off, and one for all of them */
export function Listed<T extends Item & { search?: string; }>({ title, items, clear, children }: {
    /** "10 hidden" */
    title: string;
    items: T[];
    clear: Clear<T>;
    /** Another button for the whole list */
    children?: ReactNode;
}) {
    const [query, setQuery] = useState("");
    const isLong = items.length > FIRST;
    const words = isLong ? query.trim().toLowerCase() : "";
    const shown = items.filter(({ name, detail, search }) => [name, search ?? detail].some(says => typeof says === "string" && says.toLowerCase().includes(words)));

    return (
        <Section title={title} action={<>{children}{!!items.length && <ClearButton items={shown} narrowed={shown.length < items.length} clear={clear} />}</>}>
            {isLong && <SearchField size="sm" value={query} onChange={setQuery} />}
            {!!items.length && !shown.length && <Hint>No results</Hint>}
            {!!shown.length && (
                <Cards first={FIRST}>
                    {shown.map(item => {
                        const { id, name, detail, image, icon, square, mark, open, more } = item;
                        return (
                            <Card key={id} name={name} detail={detail} image={image} icon={icon} square={square} mark={mark} open={open}>
                                {more && <IconButton icon={more.icon} label={more.text} size="xs" onClick={more.run} />}
                                <IconButton icon={clear.icon} label={clear.label} size="xs" onClick={() => remember(`${clear.label} ${name}`, clear.run([item]))} />
                            </Card>
                        );
                    })}
                </Cards>
            )}
        </Section>
    );
}
