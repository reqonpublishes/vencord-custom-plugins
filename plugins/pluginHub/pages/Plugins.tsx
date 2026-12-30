/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { React, Tooltip } from "@webpack/common";
import type { ReactNode } from "react";

import { Art } from "../../_shared/art";
import { Module, Modules } from "../../_shared/Module";
import { Switch } from "../../_shared/native";
import { Entry, isOn, isWaiting, problemOf, statusOf } from "../hub";
import { cl, flip } from "./parts";
import { opens } from "./Window";

/** What a plugin says under its name. A number by itself would not say of what */
const says = ({ plugin, section }: Entry) => {
    const status = statusOf(plugin);
    const word = { hide: "hidden", inspect: "changed", fake: plugin === "FakeNotifications" ? "set" : plugin === "FakeTime" ? "moved" : "added" }[section as string];
    if (typeof status === "number" && word) return `${status} ${word}`;
    return status || (isOn(plugin) ? "On" : "Off");
};

/** A plugin and its switch. A press on it opens what there is to it */
function PluginModule({ entry, update, detail, ...hover }: { entry: Entry; update(): void; detail: ReactNode; }) {
    const { plugin, label } = entry;
    const id = React.useId();
    const waiting = isWaiting(plugin);
    const on = waiting || isOn(plugin);

    return (
        <Module
            {...hover}
            icon={<Art of={plugin} off={!on} />}
            name={label}
            nameId={id}
            detail={detail}
            problem={waiting ? "Reload needed" : on && problemOf(plugin)}
            onPress={opens(entry, update)}
        >
            <Switch labelledBy={id} checked={on} onChange={on => { flip(entry, on); update(); }} />
        </Module>
    );
}

/** Plugins next to each other, each with what it is doing. How it is used is in its tooltip */
export const PluginTiles = ({ entries, update }: { entries: Entry[]; update(): void; }) => (
    <div className={cl("tiles")}>
        {entries.map(entry => (
            <Tooltip key={entry.plugin} text={entry.how} {...{ delay: 500 }}>
                {({ onMouseEnter, onMouseLeave }: any) => <PluginModule entry={entry} update={update} detail={says(entry)} {...{ onMouseEnter, onMouseLeave }} />}
            </Tooltip>
        ))}
    </div>
);

/** Plugins under each other, each with what it does */
export const PluginRows = ({ entries, update }: { entries: Entry[]; update(): void; }) =>
    <Modules>{entries.map(entry => <PluginModule key={entry.plugin} entry={entry} update={update} detail={entry.how} />)}</Modules>;
