/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { classNameFactory } from "@api/Styles";
import { SettingsTab } from "@components/settings/tabs/BaseTab";
import type { ReactNode } from "react";

import { RefreshIcon } from "../../_shared/icons";
import { Module } from "../../_shared/Module";
import { Button } from "../../_shared/native";
import { say } from "../../_shared/say";
import { Groups, useRedraw } from "../../_shared/ui";
import { Entry, isWaiting, setOn } from "../hub";
import { onProtectionChange } from "../protect";

export const cl = classNameFactory("vc-hub-");

/** A page of Discord's settings, laid out like Discord's own */
export const Page = ({ children }: { children: ReactNode; }) => <SettingsTab><Groups>{children}</Groups></SettingsTab>;

/** Draw the page again when a share starts or ends, as that switches plugins. Hands back how to when something else did */
export const useUpdate = () => useRedraw(onProtectionChange);

/** Switch a plugin from one of the pages */
export function flip({ plugin, label }: Entry, on: boolean) {
    if (setOn(plugin, on) === "failed") say(`Could not turn ${label} ${on ? "on" : "off"}`, "critical");
}

/** There while a plugin on the page was switched on that only starts as Discord does */
export const ReloadNeeded = ({ entries }: { entries: Entry[]; }) => entries.some(({ plugin }) => isWaiting(plugin)) && (
    <Module icon={<RefreshIcon />} name="Reload needed" detail="To turn on what you switched on">
        <Button text="Reload" onClick={() => location.reload()} />
    </Module>
);
