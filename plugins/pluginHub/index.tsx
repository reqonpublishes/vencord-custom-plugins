/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./shared.css";
import "./styles.css";

import { definePluginSettings, Settings } from "@api/Settings";
import SettingsPlugin from "@plugins/_core/settings";
import { closeAllModals } from "@utils/modal";
import definePlugin, { OptionType } from "@utils/types";
import { SettingsRouter } from "@webpack/common";

import { applyOffList, FAKES, installed } from "./hub";
import { lists, openOn, Pages } from "./HubPage";
import { ChatIcon, GearIcon, SyncIcon, TuneIcon, WrenchIcon } from "./icons";
import { isProtecting, onProtectionChange, pageHidden, refresh, startProtection, stopProtection } from "./protect";
import { ACCOUNT_MENU, endShowing, openAccountMenu, quickToggles } from "./quick";
import { About, IconButton } from "./ui";

const KEY = "vencord_additional_settings";

export const settings = definePluginSettings({
    // Everything below is set on Reqord Settings itself; this page only leads there
    open: {
        type: OptionType.COMPONENT,
        component: () => (
            <IconButton icon={TuneIcon} variant="primary" onClick={() => { closeAllModals(); SettingsRouter.openUserSettings("vencord_additional_settings_panel"); }}>
                Open Reqord Settings
            </IconButton>
        )
    },
    // Which plugins were on when Turn Off was pressed, so Turn On brings back those
    // and not every plugin there is.
    paused: {
        type: OptionType.CUSTOM,
        default: [] as string[]
    },
    // Which plugins are switched off from this page. Vencord still has them as enabled, so
    // they are stopped again on every start rather than never loaded. The fake ones start off.
    off: {
        type: OptionType.CUSTOM,
        default: [...FAKES]
    },
    shareProtection: {
        type: OptionType.BOOLEAN,
        hidden: true,
        displayName: "Screen Share Protection",
        description: "Keeps Inspect and Hide on while you share.",
        default: true,
        onChange: () => refresh()
    },
    streamerMode: {
        type: OptionType.BOOLEAN,
        hidden: true,
        displayName: "Also when Streamer Mode is on",
        description: "Discord turns it on by itself when it sees OBS or another recorder.",
        default: true,
        onChange: () => refresh()
    },
    shareHideNew: {
        type: OptionType.BOOLEAN,
        hidden: true,
        displayName: "Hide anything new",
        description: "New friends, DMs and servers stay hidden until the share ends.",
        default: true,
        onChange: () => refresh()
    },
    shareHideMenus: {
        type: OptionType.BOOLEAN,
        hidden: true,
        displayName: "Hide right-click buttons",
        description: "Hides plugin buttons while you share.",
        default: true,
        onChange: () => refresh()
    },
    shareHidePage: {
        type: OptionType.BOOLEAN,
        hidden: true,
        displayName: "Hide this page",
        description: "Takes Reqord Settings out of the sidebar while you share.",
        default: false,
        onChange: () => refresh()
    },
    sharePlain: {
        type: OptionType.BOOLEAN,
        hidden: true,
        displayName: "Look like plain Discord",
        description: "Hides Vencord and every other plugin while you share.",
        default: false,
        onChange: () => refresh()
    },
    shareRestore: {
        type: OptionType.BOOLEAN,
        hidden: true,
        displayName: "Turn plugins back off after",
        description: "Plugins turned on for the share go back off when it ends.",
        default: true
    },
    // Plugins left alone during a share: on if they were on, off if they were off. Picked on
    // the Reqord Settings page.
    shareSkip: {
        type: OptionType.CUSTOM,
        default: [...FAKES],
        onChange: () => refresh()
    },
    // When the plugins' right-click entries show: "always", "ctrl" or "never". Chosen on the page.
    menuButtons: {
        type: OptionType.CUSTOM,
        default: "always" as "always" | "ctrl" | "never",
        onChange: () => publishMenuMode()
    },
    // When the buttons in the bar above a message show, the same three ways
    hoverButtons: {
        type: OptionType.CUSTOM,
        default: "ctrl" as "always" | "ctrl" | "never",
        onChange: () => publishMenuMode()
    },
    // How the page lays the plugins out: tiles, or the list it had before. Switched on the page.
    layout: {
        type: OptionType.STRING,
        description: "Tiles or list, on Reqord Settings",
        hidden: true,
        default: "tiles"
    },
    // Whether Ctrl+Z takes back the last hide or fake. Switched on the page.
    undo: {
        type: OptionType.BOOLEAN,
        description: "Ctrl+Z takes back the last hide or fake",
        hidden: true,
        default: true,
        onChange: () => publishMenuMode()
    }
});

/**
 * Tell the other plugins when to show their buttons: in right-click menus, and in the bar above
 * a message.
 *
 * Left on the window, as the screen share is, so none of them depends on this one: with it
 * gone, the choice is gone and each plugin's own takes over.
 */
export function publishMenuMode(on = true) {
    (window as any).vcMenuMode = on ? settings.store.menuButtons ?? "always" : undefined;
    (window as any).vcHoverMode = on ? settings.store.hoverButtons ?? "ctrl" : undefined;
    (window as any).vcUndoOff = on && settings.store.undo === false;
}

const SECTION = "reqord_section";
const MESSAGES = "reqord_messages";

/** Go from a plugin's own window to its list on the Messages page */
function openList(plugin: string) {
    openOn(plugin);
    closeAllModals();
    SettingsRouter.openUserSettings(MESSAGES + "_panel");
}

/** The pages of Reqord's own section in Discord's settings, under Vencord's */
function pages() {
    return [
        // the key the page has always had, so links to it still land here
        { key: KEY, title: "Home", panelTitle: "Reqord", Component: Pages.Home, Icon: TuneIcon },
        lists().length > 0 && { key: MESSAGES, title: "Messages", Component: Pages.Messages, Icon: ChatIcon },
        { key: "reqord_tools", title: "Tools", Component: Pages.Tools, Icon: WrenchIcon },
        { key: "reqord_settings", title: "Settings", Component: Pages.Settings, Icon: GearIcon },
        installed().some(entry => entry.plugin === "CloudSync") && { key: "reqord_sync", title: "Sync", Component: Pages.Sync, Icon: SyncIcon }
    ].filter(Boolean) as Parameters<typeof SettingsPlugin.buildEntry>[0][];
}

let shown = false;
let realBuildLayout: ((builder: any) => any) | null = null;

/**
 * Vencord builds its section of the sidebar each time settings open. Ours is put right above
 * it, as a section of its own, so these plugins are not squeezed in among Vencord's pages.
 * Looking like plain Discord swaps this whole builder out for the share, which takes ours too.
 */
function withSection(this: any, builder: any) {
    const layout = realBuildLayout!.call(this, builder);
    if (!shown || builder?.key !== "$Root" || !Array.isArray(layout) || layout.some(node => node?.key === SECTION)) return layout;

    const at = layout.findIndex(node => node?.key === "vencord_section");
    if (at === -1) return layout;

    layout.splice(at, 0, {
        key: SECTION,
        type: layout[at].type,
        useTitle: () => "Reqord Settings",
        buildLayout: () => pages().map(page => SettingsPlugin.buildEntry(page))
    });
    return layout;
}

/** Put the section in Discord's settings sidebar, or take it out */
function listed(on: boolean) {
    shown = on;
    // the plugins' own windows show a way here only while here is there to go to
    (window as any).vcOpenList = on ? openList : undefined;
    if (on && !realBuildLayout) {
        realBuildLayout = SettingsPlugin.buildLayout;
        SettingsPlugin.buildLayout = withSection;
    }
}

/** Give Vencord its own sidebar builder back, unless something has since put its own on top */
function unlist() {
    shown = false;
    (window as any).vcOpenList = undefined;
    if (realBuildLayout && SettingsPlugin.buildLayout === withSection) SettingsPlugin.buildLayout = realBuildLayout;
    realBuildLayout = null;
}

/**
 * A page listing everything that is hidden and faked is the last thing to have in the
 * sidebar of a shared screen, so it is taken out while one is being shared.
 */
let unwatch: (() => void) | null = null;

/** The wait before the off list is applied, kept so stopping first can call it off */
let pending: ReturnType<typeof setTimeout> | null = null;

export default definePlugin({
    name: "PluginHub",
    description: "Every one of these plugins in one place, under Vencord.",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    settings,

    patches: [
        {
            // Your account in the bottom left, when Vencord's AccountPanelServerProfile is not
            // already giving it a right-click menu of the same name
            find: "handleOpenSettingsContextMenu=",
            predicate: () => !Settings.plugins.AccountPanelServerProfile?.enabled,
            replacement: {
                match: /ref:(\i),style:\i(?=.{0,250}#{intl::USER_PROFILE_ACCOUNT_POPOUT_BUTTON_A11Y_LABEL})/,
                replace: "$&,onContextMenu:$self.openAccountMenu"
            }
        }
    ],

    contextMenus: {
        [ACCOUNT_MENU]: quickToggles
    },

    openAccountMenu,

    settingsAboutComponent: () => (
        <About
            icon={TuneIcon}
            title="All of these plugins in one place"
            note={false}
            steps={[
                <>Open Discord's settings and look under <strong>Vencord</strong> for <strong>Reqord Settings</strong>.</>,
                <>Turn a plugin off there to see the real thing, and on again to get your version back. Nothing is forgotten.</>,
                <><strong>Turn Off</strong> switches them all off at once.</>,
                <>Right-click your account in the bottom left and tick Show Hidden to see everything the Hide plugins hide for a moment. They stay on, and a screen share hides it all again.</>,
                <><strong>Screen Share Protection</strong> switches them all back on while you share your screen.</>
            ]}
        />
    ),

    start() {
        listed(true);
        // "shift" was the held key before Ctrl
        if ((settings.store.menuButtons as string) === "shift") settings.store.menuButtons = "ctrl";
        publishMenuMode();
        unwatch = onProtectionChange(() => {
            listed(!pageHidden());
            if (isProtecting()) endShowing();
        });

        // After this turn of the loop, by which time Vencord has started every plugin it is
        // going to - including the ones that are meant to be off.
        pending = setTimeout(() => {
            pending = null;
            applyOffList();
            // After the off list, so a share already running when Discord loads is seen with
            // the plugins in the state they are meant to be in.
            startProtection();
        }, 0);
    },

    stop() {
        // Stopped before it got going: nothing is to start watching for shares afterwards.
        if (pending) clearTimeout(pending);
        pending = null;

        stopProtection();
        publishMenuMode(false);
        unwatch?.();
        unwatch = null;
        unlist();
    }
});
