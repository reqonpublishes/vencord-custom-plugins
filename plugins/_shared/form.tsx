/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { TextArea, useState } from "@webpack/common";
import type { ReactNode } from "react";

import { cl } from "./classes";
import { DateField } from "./DateField";
import { TextButton, TextInput } from "./native";
import { faceOf, findPeople } from "./people";
import { Faces, PersonPicker, SOMEONE_ELSE } from "./pick";
import { Section } from "./ui";

/** What the windows of these plugins have in common */

/** What a switch opens, right under it */
export const Nested = ({ children }: { children: ReactNode; }) => <div className={cl("nested")}>{children}</div>;

/** What a message says. Ctrl+Enter in it is the same as the window's own button */
export const MessageText = ({ label = "Message", value, onChange, onDone }: { label?: string; value: string; onChange(text: string): void; onDone(): void; }) => (
    <TextArea
        label={label}
        value={value}
        onChange={onChange}
        rows={2}
        autosize
        autoFocus
        spellCheck={false}
        onKeyDown={(event: any) => event.key === "Enter" && (event.ctrlKey || event.metaKey) && onDone()}
    />
);

/** Words to type in one after the other. Each is a tag in the field once Enter is pressed, as in Discord's New Group window */
export function TagsField({ label, placeholder, tags, onTags, typed, onType, onAdd }: {
    label: string;
    placeholder: string;
    tags: string[];
    onTags(tags: string[]): void;
    typed: string;
    onType(text: string): void;
    onAdd(): void;
}) {
    return (
        <TextInput
            aria-label={label}
            placeholder={tags.length ? "" : placeholder}
            helperText="Press Enter to add"
            fullWidth
            autoFocus
            leading={{ type: "tags", label, items: tags.map(tag => ({ id: tag, label: tag })), onRemove: (gone: Set<string>) => onTags(tags.filter(tag => !gone.has(tag))) }}
            value={typed}
            onChange={onType}
            onKeyDown={(event: any) => {
                if (event.key === "Enter") onAdd();
                else if (event.key === "Backspace" && !typed) onTags(tags.slice(0, -1));
            }}
        />
    );
}

// ---------------------------------------------------------------- when

const minuteOf = (ms: number) => Math.floor(ms / 60_000);

/** A day and a time, and one press back to the time `to` says, while it is another */
export function TimeField({ label, value, to: [name, time], onChange, children }: {
    label: string;
    value: number;
    to: [name: string, time: number];
    onChange(ms: number): void;
    /** What there is to say about it */
    children?: ReactNode;
}) {
    // The picker knows no seconds. The minute that time is in is that very time
    const pick = (ms: number) => onChange(minuteOf(ms) === minuteOf(time) ? time : ms);

    return (
        <Section title={label} action={minuteOf(value) !== minuteOf(time) && <TextButton text={name} onClick={() => onChange(time)} />}>
            <DateField value={value} onChange={pick} withTime />
            {children}
        </Section>
    );
}

// ---------------------------------------------------------------- who

/** Who something is from: somebody in the chat, or with `anyone` whoever you search for */
export function PersonField({ label, people, picked, onPick, anyone }: { label: string; people: string[]; picked: string; onPick(id: string): void; anyone?: boolean; }) {
    const [searching, setSearching] = useState(false);
    const near = people.slice(0, 6);

    return (
        <Section title={label}>
            {searching
                ? (
                    <PersonPicker
                        label={label}
                        people={words => (words ? findPeople(words) : [...new Set([...near, ...findPeople("")])]).map(faceOf)}
                        picked={picked}
                        onPick={onPick}
                        autoFocus
                    />
                )
                : (
                    <Faces
                        label={label}
                        items={anyone ? [...near.map(faceOf), SOMEONE_ELSE] : near.map(faceOf)}
                        picked={picked}
                        onPick={id => id === SOMEONE_ELSE.id ? setSearching(true) : onPick(id)}
                    />
                )}
        </Section>
    );
}
