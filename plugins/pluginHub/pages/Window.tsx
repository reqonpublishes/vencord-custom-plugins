/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { OptionType } from "@utils/types";
import { RenderModalProps } from "@vencord/discord-types";
import { openModal } from "@webpack/common";

import { SelectRow, SwitchRow } from "../../_shared/native";
import { Window } from "../../_shared/Window";
import { Entry, pluginOf } from "../hub";
import { openList } from "../sidebar";
import { cl } from "./parts";

/** The options of a plugin there is something to see of, by name */
const optionsOf = (plugin: string): [name: string, option: any][] => Object.entries<any>(pluginOf(plugin).settings?.def ?? {})
    .filter(([, { type, hidden }]) => type !== OptionType.CUSTOM && !(typeof hidden === "function" ? hidden() : hidden));

export const hasOptions = (plugin: string) => !!optionsOf(plugin).length;

function Option({ settings, name, option }: { settings: any; name: string; option: any; }) {
    const { [name]: value } = settings.use([name]);
    const props = {
        label: option.displayName,
        description: option.description || undefined,
        onChange: (next: any) => void (settings.store[name] = next)
    };

    if (option.type === OptionType.COMPONENT) return <option.component />;
    if (option.type === OptionType.SELECT) return <SelectRow {...props} value={value} options={option.options.map((one: any) => [one.value, one.label])} />;
    return <SwitchRow {...props} checked={value} />;
}

/** A plugin's list and options. How it is used is at the top */
const PluginWindow = ({ rootProps, entry: { plugin, label, how } }: { rootProps: RenderModalProps; entry: Entry; }) => (
    <Window {...rootProps} size="md" title={label} subtitle={how}>
        <div className={cl("options")}>
            {optionsOf(plugin).map(([name, option]) => <Option key={name} settings={pluginOf(plugin).settings} name={name} option={option} />)}
        </div>
    </Window>
);

/** What a press on a plugin opens: its list on the Messages page, or a window with what there is to it. Nothing for some */
export function opens(entry: Entry, onClose: () => void): (() => void) | undefined {
    if (pluginOf(entry.plugin).hubList) return () => openList(entry.plugin);
    if (hasOptions(entry.plugin)) return () => void openModal(rootProps => <PluginWindow rootProps={rootProps} entry={entry} />, { onCloseCallback: onClose });
}
