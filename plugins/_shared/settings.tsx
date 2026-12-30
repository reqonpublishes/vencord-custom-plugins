/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { OptionType } from "@utils/types";
import type { ReactNode } from "react";

import { choices } from "./choices";
import { ownChoice } from "./hoverButton";
import { CheckIcon } from "./icons";
import { cl } from "./ui";

/**
 * The settings these plugins have in common, so they look and work the same in each of them. Spread
 * them into definePluginSettings.
 *
 * A row of chips stands for settings of its own, which are there as ever and only not drawn.
 */

/** The settings of the plugin they go in. Asked for when they are drawn, as they do not exist before */
type Settings = () => any;

function Chips({ title, detail, role, children }: { title: string; detail: string; role: "group" | "radiogroup"; children: ReactNode; }) {
    return (
        <div className={cl("menus")}>
            <div className={cl("menus-title")}>{title}</div>
            <div className={cl("menus-detail")}>{detail}</div>
            <div className={cl("menu-chips")} role={role} aria-label={title}>{children}</div>
        </div>
    );
}

const chip = (on: boolean) => ({ type: "button" as const, className: cl("menu-chip", on ? "menu-chip-on" : "") });
const Tick = () => <CheckIcon height={14} width={14} />;

type Drawn<K extends string> = Record<K, { type: OptionType.COMPONENT; component: () => ReactNode; }>;
type OnOff<K extends string> = Record<K, { type: OptionType.BOOLEAN; hidden: true; description: string; default: boolean; }>;
type OneOf<K extends string> = Record<K, { type: OptionType.STRING; hidden: true; description: string; default: string; }>;

/** Some things to switch on and off, as one row of toggles instead of a switch and a sentence for each */
export function toggles<Row extends string, K extends string>(settings: Settings, row: Row, title: string, detail: string, items: Record<K, string>, off: NoInfer<K>[] = []) {
    const all = Object.entries(items) as [K, string][];

    function Toggles() {
        const { store, use } = settings();
        const now = use(all.map(([key]) => key));

        return (
            <Chips title={title} detail={detail} role="group">
                {all.map(([key, label]) => {
                    const on = now[key] ?? !off.includes(key);
                    return (
                        <button key={key} {...chip(on)} aria-pressed={on} onClick={() => void (store[key] = !on)}>
                            {on && <Tick />}
                            <span>{label}</span>
                        </button>
                    );
                })}
            </Chips>
        );
    }

    return {
        [row]: { type: OptionType.COMPONENT, component: Toggles },
        ...Object.fromEntries(all.map(([key, label]) => [key, { type: OptionType.BOOLEAN, hidden: true, description: `${title}: ${label}`, default: !off.includes(key) }]))
    } as Drawn<Row> & OnOff<K>;
}

/** One out of a few, as the same kind of chips. The first is what it is to begin with, unless `first` says another */
export function oneOf<K extends string>(settings: Settings, key: K, title: string, detail: string, options: readonly (readonly [value: string, label: string])[], { first = options[0][0], read = (now: any): string => now ?? first, isShown = (): boolean => true } = {}) {
    function OneOf() {
        const { store, use } = settings();
        const now = read(use([key])[key]);
        if (!isShown()) return null;

        return (
            <Chips title={title} detail={detail} role="radiogroup">
                {options.map(([value, label]) => (
                    <button key={value} {...chip(now === value)} role="radio" aria-checked={now === value} onClick={() => void (store[key] = value)}>
                        {now === value && <Tick />}
                        <span>{label}</span>
                    </button>
                ))}
            </Chips>
        );
    }

    return {
        [key + "Choice"]: { type: OptionType.COMPONENT, component: OneOf },
        [key]: { type: OptionType.STRING, hidden: true, description: title, default: first }
    } as Drawn<`${K}Choice`> & OneOf<K>;
}

/** Which right-click menus a plugin's entries are in */
export const menuSettings = <K extends string>(settings: Settings, entries: string, menus: Record<K, string>) =>
    toggles(settings, "menus", "Show in menus", `Which menus show ${entries}.`, menus);

/**
 * When a plugin's button above a message shows. Not drawn with Reqord Settings on: Hover buttons
 * there decides for every plugin at once, and a second answer here would only contradict it.
 */
export const hoverSettings = (settings: Settings, name: string) =>
    oneOf(settings, "button", "Hover button", `When the ${name} button shows above a message.`, [["always", "Always"], ["ctrl", "Holding Ctrl"], ["never", "Never"]], {
        first: "ctrl",
        read: ownChoice,
        isShown: () => choices.hover === null
    });

/** Whether what you did with a plugin is still there after a restart. Switched off, nothing of it is left on disk */
export const keepSetting = (what: string, keep: (on: boolean) => void) => ({
    persist: {
        type: OptionType.BOOLEAN as const,
        displayName: "Keep after restart",
        description: `${what} after a restart.`,
        default: true,
        onChange: keep
    }
});
