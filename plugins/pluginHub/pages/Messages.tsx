/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { wrapTab } from "@components/settings/tabs/BaseTab";
import { useState } from "@webpack/common";
import type { ComponentType } from "react";

import { TextButton } from "../../_shared/native";
import { Hint, Tabs } from "../../_shared/ui";
import { entryOf, isOn, pluginOf } from "../hub";
import { cl, flip, Page, useUpdate } from "./parts";

/** The plugins with a list of what they did to messages, in the order of their tabs */
const LISTS = ["InspectMessages", "FakeMessages", "FakeCalls", "HideMessages"];

interface List { label: string; Panel: ComponentType; }

/** Those that are here */
export const lists = () => LISTS.flatMap(plugin => {
    const entry = entryOf(plugin);
    const list: List | undefined = pluginOf(plugin)?.hubList;
    return entry && list ? [{ entry, ...list }] : [];
});

/** The tab it opens on: the one it was last on, or the one of the plugin that leads here */
let last = "";
export const showTab = (plugin: string) => void (last = plugin);

function Messages() {
    const update = useUpdate();
    const [picked, setPicked] = useState(last);
    const all = lists();
    const { entry, Panel } = all.find(({ entry }) => entry.plugin === picked) ?? all[0];

    return (
        <Page>
            <Tabs
                tabs={all.map(({ entry: { plugin, icon }, label }) => [plugin, label, icon])}
                picked={entry.plugin}
                onPick={plugin => {
                    showTab(plugin);
                    setPicked(plugin);
                }}
            />

            {!isOn(entry.plugin) && (
                <div className={cl("off")}>
                    <Hint>{entry.label} is off</Hint>
                    <TextButton text="Turn On" onClick={() => { flip(entry, true); update(); }} />
                </div>
            )}
            <Panel key={entry.plugin} />
        </Page>
    );
}

export const MessagesPage = wrapTab(Messages, "Messages");
