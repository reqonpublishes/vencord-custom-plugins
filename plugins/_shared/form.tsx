/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { FormSwitch } from "@components/FormSwitch";
import { React, TextArea } from "@webpack/common";
import type { ComponentPropsWithoutRef, ReactNode } from "react";

import { DateField } from "./DateField";
import { CheckIcon, IconComponent, LockIcon, PersonIcon } from "./icons";
import { cl } from "./ui";

/** What these plugins' windows are made of. Each part keeps its distance from the next one by itself */

/** Some fields under a heading */
export function Section({ label, children }: { label?: string; children: ReactNode; }) {
    return (
        <section className={cl("section")}>
            {label && <h3 className={cl("label")}>{label}</h3>}
            {children}
        </section>
    );
}

/** A line under a field. One that warns is about something you may not want */
export function Hint({ children, warns }: { children: ReactNode; warns?: boolean; }) {
    return <div className={cl("hint", warns ? "hint-warn" : "")}>{children}</div>;
}

/** The line at the end of a window that says nobody else sees any of it */
export function Private({ children }: { children: ReactNode; }) {
    return (
        <div className={cl("footnote")}>
            <LockIcon height={14} width={14} />
            <span>{children}</span>
        </div>
    );
}

// ---------------------------------------------------------------- picking

/** A small button under a field */
export function Chip({ onClick, children, on, wide }: { onClick(): void; children: string; on?: boolean; wide?: boolean; }) {
    return (
        <button type="button" className={cl("chip", on ? "chip-on" : "", wide ? "chip-wide" : "")} onClick={onClick}>
            {children}
        </button>
    );
}

/** A row of them, as wide as the field above */
export const Chips = ({ children }: { children: ReactNode; }) => <div className={cl("shifts")}>{children}</div>;

/** A few to pick from, side by side as long as they fit, or in a list to scroll through */
export const Choices = ({ children, list }: { children: ReactNode; list?: boolean; }) => <div className={cl("choices", list ? "choices-list" : "")}>{children}</div>;

/** One of them: usually a person or a chat. With nothing to pick, it only says which one this is about */
export function Choice({ on, many, onPick, image, icon: Icon = PersonIcon, name, detail }: {
    on?: boolean;
    /** More than one can be picked at once, so each has a box to tick */
    many?: boolean;
    onPick?(): void;
    image?: string | null;
    icon?: IconComponent;
    name: string;
    detail?: string;
}) {
    const inside = (
        <>
            {image ? <img src={image} alt="" /> : <div className={cl("choice-blank")}><Icon height={16} width={16} /></div>}
            <div className={cl("choice-text")}>
                <div className={cl("choice-name")}>{name}</div>
                {detail && <div className={cl("choice-detail")}>{detail}</div>}
            </div>
            {many && <div className={cl("tick", on ? "tick-on" : "")}>{on && <CheckIcon height={16} width={16} />}</div>}
        </>
    );

    if (!onPick) return <div className={cl("choice", "choice-still")}>{inside}</div>;
    return <button type="button" className={cl("choice", on ? "choice-on" : "")} aria-pressed={!!on} onClick={onPick}>{inside}</button>;
}

/** Switches that belong together, with a line between each */
export const Switches = ({ children }: { children: ReactNode; }) => <div className={cl("card")}>{children}</div>;

export function Switch({ title, detail, value, onChange }: { title: string; detail?: string; value: boolean; onChange(on: boolean): void; }) {
    return (
        <div className={cl("switch-row")}>
            <FormSwitch className={cl("switch")} title={title} description={detail} value={value} onChange={onChange} hideBorder />
        </div>
    );
}

/** What a switch opens, right under it */
export const Nested = ({ children }: { children: ReactNode; }) => <div className={cl("nested")}>{children}</div>;

// ---------------------------------------------------------------- typing

/** A line to type in, with what belongs at its end */
export function TextBox({ onChange, children, ...props }: Omit<ComponentPropsWithoutRef<"input">, "onChange"> & { onChange(text: string): void; }) {
    return (
        <div className={cl("field")}>
            <input type="text" {...props} className={cl("input")} onChange={event => onChange(event.currentTarget.value)} />
            {children}
        </div>
    );
}

/** What a message says. Ctrl+Enter in it is the same as the window's own button */
export function MessageText({ value, onChange, onDone }: { value: string; onChange(text: string): void; onDone(): void; }) {
    return (
        <TextArea
            value={value}
            onChange={onChange}
            placeholder="What the message says (markdown works)"
            rows={3}
            autosize
            autoFocus
            spellCheck={false}
            onKeyDown={(event: React.KeyboardEvent) => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) onDone();
            }}
        />
    );
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const NUDGES: [label: string, ms: number][] = [["-1d", -DAY], ["-1h", -HOUR], ["-5m", -5 * MINUTE], ["+5m", 5 * MINUTE], ["+1h", HOUR], ["+1d", DAY]];

/** A day and a time, with buttons that move it by a little. `sets` are more of them, each going to a time of its own */
export function TimeField({ value, onChange, sets = { Now: Date.now } }: { value: number; onChange(ms: number): void; sets?: Record<string, () => number>; }) {
    return (
        <>
            <DateField value={value} withTime maxToday={false} onChange={onChange} />
            <Chips>
                {NUDGES.map(([label, ms]) => <Chip key={label} onClick={() => onChange(value + ms)}>{label}</Chip>)}
                {Object.entries(sets).map(([label, time]) => <Chip key={label} wide onClick={() => onChange(time())}>{label}</Chip>)}
            </Chips>
        </>
    );
}
