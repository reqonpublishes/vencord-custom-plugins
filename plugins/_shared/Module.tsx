/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./module.css";

import type { KeyboardEvent, ReactNode } from "react";

import { cl } from "./classes";

interface ModuleProps {
    icon: ReactNode;
    name: string;
    /** The id its name gets, for the control it is the name of */
    nameId?: string;
    detail?: ReactNode;
    /** What is wrong with it, in place of the detail */
    problem?: string | false;
    /** What a press on it does */
    onPress?(): void;
    /** Whether what `onPress` unfolds is there */
    expanded?: boolean;
    /** The control at its end */
    children?: ReactNode;
    /** What is under it, on the same card */
    below?: ReactNode;
}

/** One thing on a page, as a card: its icon, what it is, and its control, all on one line */
export function Module({ icon, name, nameId, detail, problem, onPress, expanded, children, below, ...hover }: ModuleProps) {
    return (
        <div {...hover} className={cl("module")}>
            <div className={cl("module-line", onPress ? "module-press" : "")} onClick={onPress}>
                <div className={cl("module-icon")}>{icon}</div>
                <div className={cl("module-text")}>
                    {onPress
                        ? <button type="button" id={nameId} className={cl("module-name")} aria-expanded={expanded}>{name}</button>
                        : <span id={nameId} className={cl("module-name")}>{name}</span>}
                    {(problem || detail) && <div className={cl("module-detail", problem ? "module-problem" : "")} role={problem ? "alert" : undefined}>{problem || detail}</div>}
                </div>
                {children && <div className={cl("module-end")} onClick={event => event.stopPropagation()}>{children}</div>}
            </div>
            {below && <div className={cl("module-below")}>{below}</div>}
        </div>
    );
}

/** Modules under each other */
export const Modules = ({ children }: { children: ReactNode; }) => <div className={cl("modules")}>{children}</div>;

/** One out of a few, all of them in sight. The arrow keys go through them */
export function Segments<T extends string>({ label, options, value, onChange }: { label: string; options: readonly (readonly [value: T, label: string])[]; value: T; onChange(value: NoInfer<T>): void; }) {
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step) return;

        event.preventDefault();
        const next = (options.findIndex(([one]) => one === value) + step + options.length) % options.length;
        onChange(options[next][0]);
        (event.currentTarget.children[next] as HTMLElement).focus();
    };

    return (
        <div className={cl("segments")} role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
            {options.map(([one, text]) => (
                <button key={one} type="button" role="radio" aria-checked={one === value} tabIndex={one === value ? 0 : -1} className={cl("segment", one === value ? "segment-on" : "")} onClick={() => onChange(one)}>
                    {text}
                </button>
            ))}
        </div>
    );
}
