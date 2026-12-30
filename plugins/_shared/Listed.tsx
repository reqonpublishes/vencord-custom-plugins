/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useState } from "@webpack/common";
import type { ReactNode } from "react";

import { askFirst } from "./ask";
import { IconComponent, SearchIcon } from "./icons";
import { Button, TextInput } from "./native";
import { Hint, Row, Rows, Section } from "./ui";
import { remember } from "./undo";

/** What there is to do with anything on a list, with one of them or with many */
export interface Clear<T> {
    /** "Unhide" */
    label: string;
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
    detail?: string;
    image?: string | null;
    icon?: IconComponent;
    square?: boolean;
    /** What a click on it opens */
    open?(): void;
    /** What else there is to do with it */
    more?: { text: string; run(): void; };
}

/** How many are there at first. A list with more than that can be searched */
const FIRST = 8;

/** What is on a plugin's list, each with a way to take it off, and one for all of them */
export function Listed<T extends Item>({ title, items, clear, children }: {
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
    const shown = items.filter(({ name, detail }) => [name, detail].some(says => says?.toLowerCase().includes(words)));

    return (
        <Section title={title} action={<>{children}{!!items.length && <ClearButton items={shown} narrowed={shown.length < items.length} clear={clear} />}</>}>
            {isLong && <SearchField size="sm" value={query} onChange={setQuery} />}
            {!!items.length && !shown.length && <Hint>No results</Hint>}
            {!!shown.length && (
                <Rows first={FIRST}>
                    {shown.map(item => {
                        const { id, name, detail, image, icon, square, open, more } = item;
                        return (
                            <Row key={id} name={name} detail={detail} image={image} icon={icon} square={square} onClick={open}>
                                {more && <Button text={more.text} onClick={more.run} />}
                                <Button text={clear.label} onClick={() => remember(`${clear.label} ${name}`, clear.run([item]))} />
                            </Row>
                        );
                    })}
                </Rows>
            )}
        </Section>
    );
}
