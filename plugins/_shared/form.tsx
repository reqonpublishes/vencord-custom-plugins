/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { TextArea, useEffect, UserStore, UserUtils, useState, useStateFromStores } from "@webpack/common";
import type { ReactNode } from "react";

import { cl } from "./classes";
import { DateField } from "./DateField";
import { PersonAddIcon, PersonIcon } from "./icons";
import { Chips, TextButton, TextInput } from "./native";
import { myId, personOf } from "./people";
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

const isUserId = (text: string) => /^\d{17,20}$/.test(text);

/** Whoever has an ID that is being typed. Null when nobody does. Discord is asked about somebody it does not know yet */
export function useWhoHas(id: string): any {
    const user = useStateFromStores([UserStore], () => UserStore.getUser(id), [id]);
    const [nobodyHas, setNobodyHas] = useState("");

    useEffect(() => {
        if (isUserId(id) && !UserStore.getUser(id)) UserUtils.getUser(id).catch(() => setNobodyHas(id));
    }, [id]);

    return user ?? (id && nobodyHas === id ? null : undefined);
}

/** Somebody's ID to type in, with `who` that is under it once that is known */
export const UserIdField = ({ value, who, error, onChange, onDone }: { value: string; who: any; error?: string; onChange(id: string): void; onDone?(): void; }) => (
    <TextInput
        value={value}
        placeholder="User ID"
        aria-label="User ID"
        inputMode="numeric"
        fullWidth
        onChange={(text: string) => onChange(text.replace(/\D/g, ""))}
        onKeyDown={(event: any) => event.key === "Enter" && onDone?.()}
        error={who === null ? "Nobody has this ID" : error}
        helperText={who ? personOf(value).name : undefined}
    />
);

/** Past this many, picking somebody is not quick any more */
const MOST_PEOPLE = 6;
const OTHER = "other";

/** Who something is from: somebody in the chat, or with `anyone` whoever has the ID you type */
export function PersonField({ label, people, picked, onPick, anyone }: { label: string; people: string[]; picked: string; onPick(id: string): void; anyone?: boolean; }) {
    /** The ID typed for somebody else, while it is about them */
    const [other, setOther] = useState<string | null>(null);
    const who = useWhoHas(other ?? "");

    // Nobody is picked for as long as it is not known who that is
    useEffect(() => void (other !== null && onPick(who ? other : "")), [other, !!who]);

    const items = people.slice(0, MOST_PEOPLE).map(id => {
        const { name, image } = personOf(id);
        return { id, label: id === myId() ? "You" : name, icon: image ? { type: "avatar" as const, src: image } : PersonIcon };
    });
    const someone = { id: OTHER, label: "Someone else", icon: PersonAddIcon };

    return (
        <Section title={label}>
            <Chips<string>
                label={label}
                items={anyone ? [...items, someone] : items}
                picked={other === null ? picked : OTHER}
                onPick={id => {
                    setOther(id === OTHER ? "" : null);
                    if (id !== OTHER) onPick(id);
                }}
            />
            {other !== null && <UserIdField value={other} who={who} onChange={setOther} />}
        </Section>
    );
}
