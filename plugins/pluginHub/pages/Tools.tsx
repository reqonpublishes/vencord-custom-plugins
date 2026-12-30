/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { wrapTab } from "@components/settings/tabs/BaseTab";

import { GearIcon } from "../../_shared/icons";
import { Field, IconButton, Switch } from "../../_shared/native";
import { Group } from "../../_shared/ui";
import { Entry, installed, isOn, isWaiting, problemOf } from "../hub";
import { cl, flip, Page, ReloadNeeded, useUpdate } from "./parts";
import { opens } from "./Window";

/** A plugin as a line: what it does, its options if it has any, and its switch */
export function ToolRow({ entry, update }: { entry: Entry; update(): void; }) {
    const { plugin, label, how } = entry;
    const open = opens(entry, update);

    return (
        <Field label={label} description={(isOn(plugin) && problemOf(plugin)) || how} layout="horizontal">
            {({ controlId, labelId, describedById }) => (
                <div className={cl("tool")}>
                    {open && <IconButton icon={GearIcon} label={`${label} settings`} onClick={open} />}
                    <Switch
                        id={controlId}
                        labelledBy={labelId}
                        describedBy={describedById}
                        checked={isWaiting(plugin) || isOn(plugin)}
                        onChange={on => { flip(entry, on); update(); }}
                    />
                </div>
            )}
        </Field>
    );
}

function Tools() {
    const update = useUpdate();
    const tools = installed().filter(({ section }) => section === "tools");

    return (
        <Page>
            <Group>
                <ReloadNeeded entries={tools} />
                {tools.map(entry => <ToolRow key={entry.plugin} entry={entry} update={update} />)}
            </Group>
        </Page>
    );
}

export const ToolsPage = wrapTab(Tools, "Tools");
