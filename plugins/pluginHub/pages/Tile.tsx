/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { React, Tooltip } from "@webpack/common";
import type { ReactNode } from "react";

import { Art } from "../../_shared/art";
import { Switch } from "../../_shared/native";
import { Entry, isOn, isWaiting, problemOf, statusOf } from "../hub";
import { cl, flip } from "./parts";
import { opens } from "./Window";

interface TileProps {
    /** Whose icon it has */
    art: string;
    name: string;
    text?: ReactNode;
    problem?: string | false;
    on: boolean;
    disabled?: boolean;
    onFlip(on: boolean): void;
    /** What a press on it opens */
    open?(): void;
}

/** Something to switch, with its icon */
export function Tile({ art, name, text, problem, on, disabled, onFlip, open, ...hover }: TileProps) {
    const id = React.useId();

    return (
        <div {...hover} className={cl("tile", open ? "tile-click" : "")} onClick={open}>
            <Art of={art} off={!on} />
            <div className={cl("tile-text")}>
                {open
                    ? <button type="button" id={id} className={cl("tile-name")}>{name}</button>
                    : <span id={id} className={cl("tile-name")}>{name}</span>}
                {(problem || text) && <div className={cl("tile-status", problem ? "tile-problem" : "")} role={problem ? "alert" : undefined}>{problem || text}</div>}
            </div>
            <div className={cl("tile-switch")} onClick={event => event.stopPropagation()}>
                <Switch labelledBy={id} checked={on} disabled={disabled} onChange={onFlip} />
            </div>
        </div>
    );
}

/** What a plugin says under its name. A number by itself would not say of what */
const says = ({ plugin, section }: Entry) => {
    const status = statusOf(plugin);
    const word = { hide: "hidden", inspect: "changed", fake: plugin === "FakeNotifications" ? "set" : plugin === "FakeTime" ? "moved" : "added" }[section as string];
    if (typeof status === "number" && word) return `${status} ${word}`;
    return status || (isOn(plugin) ? "On" : "Off");
};

/** The tiles of these plugins */
export const Tiles = ({ entries, update, explain }: { entries: Entry[]; update(): void; explain?: boolean; }) => (
    <div className={cl("tiles")}>
        {entries.map(entry => {
            const { plugin, label, how } = entry;
            const waiting = isWaiting(plugin);
            const props: TileProps = {
                art: plugin,
                name: label,
                text: explain ? how : says(entry),
                problem: waiting ? "Reload needed" : isOn(plugin) && problemOf(plugin),
                on: waiting || isOn(plugin),
                onFlip(on) { flip(entry, on); update(); },
                open: opens(entry, update)
            };
            return explain
                ? <Tile key={plugin} {...props} />
                : <Tooltip key={plugin} text={how} {...{ delay: 500 }}>{(hover: any) => <Tile {...hover} {...props} open={props.open && (() => { hover.onClick?.(); props.open!(); })} />}</Tooltip>;
        })}
    </div>
);
