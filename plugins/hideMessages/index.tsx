/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { migratePluginSettings } from "@api/Settings";
import definePlugin from "@utils/types";
import { Channel, Message, User } from "@vencord/discord-types";
import { ChannelStore, FluxDispatcher, Menu, SelectedChannelStore } from "@webpack/common";

import { choices } from "../_shared/choices";
import { ctrlGated, GatedIcon, startCtrlTracking, stopCtrlTracking } from "../_shared/ctrlGate";
import { ChatOffIcon, CloseIcon, EyeIcon, EyeOffIcon, FlagIcon, SearchIcon, SearchOffIcon, StrikeIcon } from "../_shared/icons";
import { place } from "../_shared/menu";
import { hidesButtons } from "../_shared/share";
import { About } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { HiddenPanel } from "./HiddenPanel";
import { applyNotIn, clearNotIn, notInChanged, notInSet, renderNotIn, resetNotIn, useNotIn } from "./notIn";
import { startSearchFill, stopSearchFill } from "./searchFill";
import { settings } from "./settings";
import {
    catchUpAll,
    countHidden,
    hasHidesIn,
    hideChannel,
    hideMessage,
    hideRange,
    interceptor,
    invalidate,
    isOffSearch,
    leftOutOfChat,
    onChannelSelect,
    problem,
    restoreChat,
    setOffSearch,
    showChannel,
    snapshotChat,
    startStore,
    stats,
    stopStore
} from "./store";
import { openHideWords } from "./WordsModal";

const HideIcon: GatedIcon = EyeOffIcon;
const ShowIcon: GatedIcon = EyeIcon;

const CtrlHideIcon = ctrlGated(HideIcon);

/** The entry that opens the words for a chat, the same on a message as on the chat itself */
const wordsEntry = (channelId: string) => (
    <Menu.MenuItem
        id="vc-chm-words"
        key="vc-chm-words"
        label="Hide Words..."
        icon={StrikeIcon}
        leadingAccessory={{ type: "icon", icon: StrikeIcon }}
        action={() => openHideWords(channelId)}
    />
);

/** Leave a chat out of search, or put it back: its messages stay as they are */
const searchEntry = (channelId: string) => {
    const off = isOffSearch(channelId);
    const icon = off ? SearchIcon : SearchOffIcon;

    return (
        <Menu.MenuItem
            id="vc-chm-search"
            key="vc-chm-search"
            label={off ? "Show In Search" : "Hide From Search"}
            icon={icon}
            leadingAccessory={{ type: "icon", icon }}
            action={() => undoable(channelId, off ? "Show In Search" : "Hide From Search", () => setOffSearch(channelId, !off))}
        />
    );
};

/** Do something to a chat's hides so that Ctrl+Z puts the chat back exactly as it was */
function undoable(channelId: string, label: string, run: () => void) {
    const before = snapshotChat(channelId);
    run();
    remember(label, () => restoreChat(channelId, before));
}

let interceptorRegistered = false;

/** First half of a range selection: the message "Select From Here" was used on */
let anchor: { channelId: string; messageId: string; } | null = null;

/**
 * When the hover button shows: Hover buttons on Reqord Settings, or this plugin's own
 * choice without it. Right-click entries follow Menu buttons there, in place().
 */
const hoverMode = (): string => choices.hover ?? settings.store.button ?? "ctrl";

// Whether these show at all - always, with Ctrl, never - is Reqord Settings' choice, made in place().
const messageCtx: NavContextMenuPatchCallback = (children, { message }: { message: Message; }) => {
    if (!message || !settings.store.messageMenu) return;

    const channelId = message.channel_id;

    place(children, 10,
        <Menu.MenuItem
            id="vc-chm-message"
            key="vc-chm-message"
            label="Hide Message"
            icon={ChatOffIcon}
            leadingAccessory={{ type: "icon", icon: ChatOffIcon }}
            action={() => undoable(channelId, "Hide Message", () => hideMessage(channelId, message.id))}
        />
    );

    const armed = anchor?.channelId === channelId;

    place(children, 11,
        <Menu.MenuItem
            id="vc-chm-range"
            key="vc-chm-range"
            label={armed ? "Hide Up To Here" : "Hide From Here..."}
            icon={armed ? ChatOffIcon : FlagIcon}
            leadingAccessory={{ type: "icon", icon: armed ? ChatOffIcon : FlagIcon }}
            action={() => {
                if (!armed) {
                    anchor = { channelId, messageId: message.id };
                    return;
                }

                const from = anchor!.messageId;
                undoable(channelId, "Hide Messages", () => hideRange(channelId, from, message.id));
                anchor = null;
            }}
        />
    );

    place(children, 13, wordsEntry(channelId));
    place(children, 14, searchEntry(channelId));

    if (armed) {
        place(children, 12,
            <Menu.MenuItem
                id="vc-chm-range-cancel"
                key="vc-chm-range-cancel"
                label="Cancel Selection"
                icon={CloseIcon}
                leadingAccessory={{ type: "icon", icon: CloseIcon }}
                action={() => void (anchor = null)}
            />
        );
    }
};

function channelEntries(channelId: string) {
    // Hiding is always on offer - again, it takes in everything sent since the last time - and
    // so is taking it back, once anything here is hidden at all.
    const entries = [
        <Menu.MenuItem
            id="vc-chm-channel"
            key="vc-chm-channel"
            label="Hide Messages"
            icon={ChatOffIcon}
            leadingAccessory={{ type: "icon", icon: ChatOffIcon }}
            action={() => undoable(channelId, "Hide Messages", () => hideChannel(channelId))}
        />
    ];

    if (hasHidesIn(channelId)) {
        entries.push(
            <Menu.MenuItem
                id="vc-chm-channel-show"
                key="vc-chm-channel-show"
                label="Unhide Messages"
                icon={ShowIcon}
                leadingAccessory={{ type: "icon", icon: ShowIcon }}
                action={() => undoable(channelId, "Unhide Messages", () => showChannel(channelId))}
            />
        );
    }

    entries.push(wordsEntry(channelId), searchEntry(channelId));

    return entries;
}

/**
 * Work out which conversation a menu is about.
 *
 * Right clicking a channel hands us one directly. Right clicking a person often doesn't,
 * and in the friends list there is no open channel to fall back on either, so their DM is
 * looked up from the user instead.
 */
function resolveChannelId(channel?: Channel, user?: User) {
    return channel?.id
        ?? (user && ChannelStore.getDMFromUserId(user.id))
        ?? SelectedChannelStore.getChannelId();
}

/** Right-clicking a DM or channel in the sidebar */
const channelCtx: NavContextMenuPatchCallback = (children, { channel }: { channel?: Channel; }) => {
    if (!settings.store.channelMenu) return;

    const channelId = resolveChannelId(channel);
    if (channelId) place(children, 10, ...channelEntries(channelId));
};

/** Right-clicking a person, in the friends list or anywhere else */
const userCtx: NavContextMenuPatchCallback = (children, { channel, user }: { channel?: Channel; user?: User; }) => {
    if (!settings.store.userMenu) return;

    const channelId = resolveChannelId(channel, user);
    if (channelId) place(children, 10, ...channelEntries(channelId));
};

/** The ... menu on someone's profile, which hands us a user rather than a channel */
const profileCtx: NavContextMenuPatchCallback = (children, { user }: { user?: User; }) => {
    if (!settings.store.profileMenu) return;

    const channelId = resolveChannelId(undefined, user);
    if (!channelId) return;

    place(children, 10, ...channelEntries(channelId));
};

/** Whether the plugin is on */
let running = false;

/**
 * Showing everything hidden for a moment, with the plugin left on: its menus still work, and
 * anything hidden meanwhile goes on the list and out of sight once this ends. Never kept past a
 * restart or a stop, so it cannot be forgotten on.
 */
let peeking = false;

function peek(next: boolean) {
    if (!running || next === peeking) return;
    peeking = next;
    if (next) stopStore();
    else void startStore();
}

migratePluginSettings("HideMessages", "CustomPluginHideMessages", "CustomHideMessages");

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export default definePlugin({
    name: "HideMessages",
    description: "Hide messages, a stretch of them, a whole chat, or any with a word in it.",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    settings,

    /** What is wrong right now, for Reqord Settings. Empty when nothing is */
    hubProblem: problem,

    /** The list, for the Messages page of Reqord Settings */
    hubList: { label: "Hidden", count: countHidden, Panel: HiddenPanel },

    /** One line for Reqord Settings: what is hidden right now */
    hubSummary() {
        const { messages, ranges, channels, words, search } = stats();
        const parts = [
            messages && plural(messages, "message"),
            ranges && plural(ranges, "range"),
            channels && plural(channels, "whole conversation"),
            words && plural(words, "word")
        ].filter(Boolean);

        const hidden = parts.length ? parts.join(", ") + " hidden" : "";
        const off = search ? plural(search, "chat") + " out of search" : "";
        return [hidden, off].filter(Boolean).join(", ");
    },

    /** For Reqord's quick toggles: whether it is showing what it hides for now, and a way to switch */
    hubShowing: () => peeking,
    hubShow: (next: boolean) => peek(next),

    settingsAboutComponent: () => (
        <About
            icon={ChatOffIcon}
            title="Hide messages from your own view"
            steps={[
                <>Hover a message, or right-click it, and choose <strong>Hide Message</strong>.</>,
                <><strong>Hide From Here...</strong> then <strong>Hide Up To Here</strong> hides everything between two messages.</>,
                <>Right-click a DM, channel or person and choose <strong>Hide Messages</strong> to hide the whole history.</>,
                <>Choose <strong>Hide Words...</strong> to hide every message with a word in it, in one chat or all of them.</>,
                <>In search's <strong>Filters</strong>, <strong>Not In</strong> leaves DMs out of a search; <strong>Hide From Search</strong> leaves a chat out of every one.</>
            ]}
        />
    ),

    contextMenus: {
        "message": messageCtx,
        "channel-context": channelCtx,
        "gdm-context": channelCtx,
        "thread-context": channelCtx,
        "user-context": userCtx,
        "user-profile-actions": profileCtx,
        "user-profile-overflow-menu": profileCtx
    },

    patches: [
        {
            // A hidden message is left out of the chat as Discord builds it, so the messages
            // either side join up as if it had never been sent
            find: "isConversationChannelHeader:!0,flashKey:",
            replacement: {
                match: /(\.FORUM_POST_ACTION_BAR\}\),\i\.forEach\((\i)=>\{)/,
                replace: "$1if($self.leftOutOfChat($2))return;"
            }
        },
        // Not In, in search's Filters window: drawn under In, applied and cleared with the rest
        {
            find: ".SEARCH_FILTERS_MODAL}),",
            // a field that shows but does not apply or clear is worse than none
            group: true,
            replacement: [
                {
                    // redraw the window when the field changes
                    match: /let\{transitionState:\i,onClose:\i,searchContext:\i\}=\i,/,
                    replace: "$&vcNotIn=$self.useNotIn(),"
                },
                {
                    // the field itself, under In, drawn with In's own component
                    match: /(\i&&\(0,\i\.jsx\)\((\i),\{label:[^{}]{0,80}?,sublabel:(\i)\.type===\i\.\i\.DMS\?.{0,400}?filterType:\i\.\i\.FILTER_IN,validateFilter:\i,onBlur:\i\}\))/,
                    replace: "$1,$self.renderNotIn($3,$2)"
                },
                {
                    // Apply Filters: on for a change to Not In alone, and it takes Not In with it
                    match: /(variant:"primary",text:[^,]{0,60},onClick:\i,disabled:)!(\i)\}/,
                    replace: "$1!$2&&!$self.notInChanged()}"
                },
                {
                    match: /(\i\.\i\.dispatchSetSearchQuery\(\{query:\i,anchor:0,focus:0,performSearch:!0,replace:!0,searchQuerySource:\i\.\i\.SEARCH_FILTERS_MODAL\}\))/,
                    replace: "($self.applyNotIn(),$1)"
                },
                {
                    // Clear Filters clears Not In too
                    match: /(actionBarInput:\(0,\i\.jsx\)\(\i\.\i,\{variant:"primary",text:\i,onClick:)(\i),disabled:0===(\i)\}/,
                    replace: "$1()=>{$self.clearNotIn();$2()},disabled:0===$3&&!$self.notInSet()}"
                }
            ]
        }
    ],

    leftOutOfChat,
    useNotIn,
    renderNotIn,
    notInChanged,
    notInSet,
    applyNotIn,
    clearNotIn,

    flux: {
        // clearing the search clears what it left out
        SEARCH_QUERY_TEXT_CLEAR: resetNotIn,
        SEARCH_MESSAGES_CLEAR_ALL: resetNotIn,
        CHANNEL_SELECT({ channelId }: { channelId: string | null; }) {
            // a channel unhidden while you weren't looking reloads when you open it
            onChannelSelect(channelId);
        },
        CONNECTION_OPEN() {
            // Discord refetches the open channel whenever the gateway comes up, including
            // the very first time, which is the same moment plugins are allowed to start.
            // Re-applying here is what makes a restart come back already hidden. After this
            // dispatch rather than inside it: reloading a chat is a dispatch of its own.
            setTimeout(catchUpAll, 0);
        }
    },

    messagePopoverButton: {
        icon: HideIcon,
        render(msg) {
            const mode = hoverMode();
            if (mode === "never") return null;

            return {
                label: "Hide Message",
                icon: mode === "ctrl" || hidesButtons() ? CtrlHideIcon : HideIcon,
                message: msg,
                channel: ChannelStore.getChannel(msg.channel_id),
                onClick: () => undoable(msg.channel_id, "Hide Message", () => hideMessage(msg.channel_id, msg.id))
            };
        }
    },

    /** Told by Cloud Sync that the saved copy was replaced */
    dataChanged: invalidate,

    async start() {
        // "shift" was the held key before Ctrl
        // Older choices that no longer exist: Shift became Ctrl, and "Same as right-click
        // buttons" is simply what happens now with Reqord Settings
        if (["shift", "menus"].includes(settings.store.button as string)) settings.store.button = "ctrl";
        startCtrlTracking("HideMessages");

        // Registered before the store is read, not after: reading it is asynchronous, and
        // a channel that finishes loading in the meantime has to be seen. Flux has no
        // removeInterceptor, so this is registered once for the session and gated inside
        // the store instead.
        if (!interceptorRegistered) {
            interceptorRegistered = true;
            FluxDispatcher.addInterceptor(interceptor);
        }

        startSearchFill();
        running = true;
        peeking = false;
        await startStore();
    },

    stop() {
        anchor = null;
        running = false;
        stopCtrlTracking("HideMessages");
        stopSearchFill();
        // already off the screen while everything was showing
        if (!peeking) stopStore();
        peeking = false;
    }
});
