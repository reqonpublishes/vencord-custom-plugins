/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import SettingsPlugin from "@plugins/_core/settings";
import { closeAllModals } from "@utils/modal";
import { SettingsRouter } from "@webpack/common";

import { ChatIcon, GearIcon, HomeIcon, RefreshIcon, WrenchIcon } from "../_shared/icons";
import { entryOf } from "./hub";
import { HomePage } from "./pages/Home";
import { lists, MessagesPage, showTab } from "./pages/Messages";
import { SettingsPage } from "./pages/Settings";
import { SyncPage } from "./pages/Sync";
import { ToolsPage } from "./pages/Tools";

const SECTION = "reqord_section";
const MESSAGES = "reqord_messages";
/** What the first page has always been called, so links to it still go there */
const HOME = "vencord_additional_settings";

/** The pages of Reqord's own section in Discord's settings */
const pages = () => [
    { key: HOME, title: "Home", Component: HomePage, Icon: HomeIcon },
    ...lists().length ? [{ key: MESSAGES, title: "Messages", Component: MessagesPage, Icon: ChatIcon }] : [],
    { key: "reqord_tools", title: "Tools", Component: ToolsPage, Icon: WrenchIcon },
    { key: "reqord_settings", title: "Settings", Component: SettingsPage, Icon: GearIcon },
    ...entryOf("CloudSync") ? [{ key: "reqord_sync", title: "Sync", Component: SyncPage, Icon: RefreshIcon }] : []
];

const go = (page: string) => SettingsRouter.openUserSettings(`${page}_panel`);

/** From Vencord's window for this plugin. The settings under it close as well, and get stuck when opened again before they have */
export function openPage() {
    closeAllModals();
    let tries = 30;
    const whenClosed = () => void setTimeout(() => document.querySelector('[role="dialog"]') && tries-- ? whenClosed() : go(HOME), 100);
    whenClosed();
}

/** Go to a plugin's list on the Messages page, from another of these pages */
export function openList(plugin: string) {
    showTab(plugin);
    go(MESSAGES);
}

let theirs: ((builder: any) => any) | null = null;

/**
 * Vencord builds its section of the sidebar each time the settings open. Ours goes above it and above
 * Discord's Billing. To look like plain Discord this is swapped out for the length of a share, which takes both away.
 */
function withSection(this: any, builder: any) {
    const layout = theirs!.call(this, builder);
    const at = builder.key === "$Root" ? layout.findIndex(({ key }: any) => key === "billing_section" || key === "vencord_section") : -1;

    if (at !== -1) {
        layout.splice(at, 0, {
            key: SECTION,
            type: layout[at].type,
            useTitle: () => "Reqord",
            buildLayout: () => pages().map(page => SettingsPlugin.buildEntry(page as any))
        });
    }
    return layout;
}

export function addSection() {
    theirs = SettingsPlugin.buildLayout;
    SettingsPlugin.buildLayout = withSection;
}

/** Give Vencord its own back, unless something has put another on top since */
export function removeSection() {
    if (theirs && SettingsPlugin.buildLayout === withSection) SettingsPlugin.buildLayout = theirs;
}
