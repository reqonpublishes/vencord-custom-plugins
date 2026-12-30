/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./date.css";

import { findByPropsLazy } from "@webpack";
import { moment, Popout, useRef, useState } from "@webpack/common";

import { cl } from "./classes";
import { CalendarIcon } from "./icons";
import { goesTo12, write } from "./time";

/** Discord's own calendar: the one it opens when you schedule a server event */
const Calendar: { CalendarPicker: any; } = findByPropsLazy("CalendarPicker");

interface NumberProps { value: number; min: number; max: number; label: string; onSet(to: number): void; }

/**
 * An hour or minutes to type.
 *
 * What is typed stays as typed until you leave it, so nothing changes under your fingers. Each number
 * that fits counts right away, and one that does not is brought into range on leaving.
 */
function NumberBox({ value, min, max, label, onSet }: NumberProps) {
    const [typed, setTyped] = useState<string | null>(null);

    /** The next one up or down, around the clock */
    const step = (by: number) => {
        setTyped(null);
        onSet(value + by > max ? min : value + by < min ? max : value + by);
    };

    const leave = () => {
        if (typed) onSet(Math.min(max, Math.max(min, +typed)));
        setTyped(null);
    };

    return (
        <input
            className={cl("date-number")}
            aria-label={label}
            inputMode="numeric"
            maxLength={2}
            value={typed ?? String(value).padStart(2, "0")}
            onFocus={event => event.currentTarget.select()}
            onBlur={leave}
            onChange={event => {
                const text = event.currentTarget.value.replace(/\D/g, "");
                setTyped(text);
                if (text && +text >= min && +text <= max) onSet(+text);
            }}
            onKeyDown={event => {
                if (event.key === "Enter") event.currentTarget.blur();
                else if (event.key === "ArrowUp") step(1);
                else if (event.key === "ArrowDown") step(-1);
                else return;
                event.preventDefault();
            }}
        />
    );
}

/** A day and a time, picked the way Discord has them picked: its calendar, and numbers to type */
export function DateField({ value, onChange, withTime, upTo }: { value: number; onChange(ms: number): void; withTime?: boolean; upTo?: number; }) {
    const [open, setOpen] = useState(false);
    const button = useRef<HTMLButtonElement>(null);

    const date = new Date(value);
    const hours = date.getHours();
    const minutes = date.getMinutes();
    const by12 = goesTo12();

    const setDay = (picked: any) => {
        onChange(new Date(value).setFullYear(picked.year(), picked.month(), picked.date()));
        setOpen(false);
    };
    const setTime = (hours: number, minutes: number) => onChange(new Date(value).setHours(hours, minutes, 0, 0));

    return (
        <div className={cl("date")}>
            <Popout
                position="bottom"
                align="left"
                shouldShow={open}
                onRequestClose={() => setOpen(false)}
                targetElementRef={button}
                renderPopout={() => (
                    <div className={cl("date-calendar")}>
                        <Calendar.CalendarPicker value={moment(value)} maxDate={upTo && moment(upTo)} onSelect={setDay} autoFocus />
                    </div>
                )}
            >
                {() => (
                    <button ref={button} type="button" className={cl("date-day")} aria-expanded={open} onClick={() => setOpen(!open)}>
                        <span>{write(value, { weekday: "short", day: "numeric", month: "long", year: "numeric" })}</span>
                        <CalendarIcon size="sm" />
                    </button>
                )}
            </Popout>

            {withTime && (
                <div className={cl("date-time")}>
                    {by12
                        ? <NumberBox label="Hour" min={1} max={12} value={hours % 12 || 12} onSet={to => setTime(to % 12 + (hours < 12 ? 0 : 12), minutes)} />
                        : <NumberBox label="Hour" min={0} max={23} value={hours} onSet={to => setTime(to, minutes)} />}
                    :
                    <NumberBox label="Minutes" min={0} max={59} value={minutes} onSet={to => setTime(hours, to)} />
                    {by12 && <button type="button" className={cl("date-half")} onClick={() => setTime((hours + 12) % 24, minutes)}>{hours < 12 ? "AM" : "PM"}</button>}
                </div>
            )}
        </div>
    );
}
