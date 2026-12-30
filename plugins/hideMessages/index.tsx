/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { migratePluginSettings } from "@api/Settings";
import definePlugin from "@utils/types";
import { Channel, Message, User } from "@vencord/discord-types";
import { ChannelStore, Menu, SelectedChannelStore } from "@webpack/common";

import { early } from "../_shared/atLoad";
import { choices } from "../_shared/choices";
import { ctrlGated, startCtrlTracking, stopCtrlTracking } from "../_shared/ctrlGate";
import { listen } from "../_shared/events";
import { ChatOffIcon, CloseIcon, EyeIcon, EyeOffIcon, FlagIcon, IconComponent, SearchIcon, SearchOffIcon, StrikeIcon } from "../_shared/icons";
import { place } from "../_shared/menu";
import { hidesButtons } from "../_shared/share";
import { About } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { canShow, countHidden, hasHides, hiddenIn, hideMessage, hideRange, load, reload, setOffSearch, showChat, showMessage, stats } from "./hidden";
import { HiddenPanel } from "./HiddenPanel";
import { ask, toLoad } from "./missing";
import { applyNotIn, clearNotIn, notInChanged, notInSet, renderNotIn, resetNotIn, useNotIn } from "./notIn";
import { startSearchFill, stopSearchFill } from "./searchFill";
import { settings } from "./settings";
import { isShowing, lastShown, quote } from "./shown";
import { hideChat, problem, show, start, stop } from "./store";
import { openHideWords } from "./WordsModal";

// ---------------------------------------------------------------- right-click menus

const entry = (id: string, label: string, icon: IconComponent, action: () => void) => (
    <Menu.MenuItem id={id} key={id} label={label} icon={icon} leadingAccessory={{ type: "icon", icon }} action={action} />
);

/** The words for a chat, and whether search finds it. The same on a message as on the chat itself */
function chatEntries(channelId: string) {
    const { offSearch } = hiddenIn(channelId);
    const label = offSearch ? "Show In Search" : "Hide From Search";

    return [
        entry("vc-chm-words", "Hide Words...", StrikeIcon, () => openHideWords(channelId)),
        entry("vc-chm-search", label, offSearch ? SearchIcon : SearchOffIcon, () => remember(label, setOffSearch(channelId, !offSearch)))
    ];
}

/** What to do with one message: hide it, or bring it back when Show Hidden is all that shows it */
const choiceFor = ({ channel_id, id }: Message) => canShow(channel_id, id) ? "Unhide Message" : "Hide Message";

const choose = (message: Message) => choiceFor(message) === "Unhide Message"
    ? remember("Unhide Message", showMessage(message.channel_id, message.id))
    : remember("Hide Message", hideMessage(message));

/** Where a stretch begins: the message Hide From Here was used on */
let from: { channelId: string; id: string; } | null = null;

const messageCtx: NavContextMenuPatchCallback = (children, { message }: { message?: Message; }) => {
    if (!message || !settings.store.messageMenu) return;

    const { channel_id: channelId, id } = message;
    const choice = choiceFor(message);
    place(children, 10, entry("vc-chm-message", choice, choice === "Unhide Message" ? EyeIcon : ChatOffIcon, () => choose(message)));

    if (from?.channelId === channelId) {
        const first = from.id;
        place(children, 11, entry("vc-chm-range", "Hide Up To Here", ChatOffIcon, () => {
            from = null;
            remember("Hide Messages", hideRange(channelId, first, id));
        }));
        place(children, 12, entry("vc-chm-range-cancel", "Cancel Selection", CloseIcon, () => void (from = null)));
    } else {
        place(children, 11, entry("vc-chm-range", "Hide From Here...", FlagIcon, () => void (from = { channelId, id })));
    }

    place(children, 13, ...chatEntries(channelId));
};

/** For a chat as a whole. Hiding it again takes in what was sent since the last time */
function placeChat(children: any[], channelId?: string | null) {
    if (!channelId) return;

    place(children, 10,
        entry("vc-chm-channel", "Hide Messages", ChatOffIcon, () => remember("Hide Messages", hideChat(channelId))),
        hasHides(channelId) && entry("vc-chm-channel-show", "Unhide Messages", EyeIcon, () => remember("Unhide Messages", showChat(channelId))),
        ...chatEntries(channelId)
    );
}

const channelCtx: NavContextMenuPatchCallback = (children, { channel }: { channel?: Channel; }) => {
    if (settings.store.channelMenu) placeChat(children, channel?.id ?? SelectedChannelStore.getChannelId());
};

/** The chat a person's menu is about. In the friends list and on a profile that is your DM with them */
const chatWith = (user?: User, channel?: Channel) =>
    channel?.id ?? (user && ChannelStore.getDMFromUserId(user.id)) ?? SelectedChannelStore.getChannelId();

const userCtx: NavContextMenuPatchCallback = (children, { channel, user }: { channel?: Channel; user?: User; }) => {
    if (settings.store.userMenu) placeChat(children, chatWith(user, channel));
};

const profileCtx: NavContextMenuPatchCallback = (children, { user }: { user?: User; }) => {
    if (settings.store.profileMenu) placeChat(children, chatWith(user));
};

// ---------------------------------------------------------------- the button above a message

const ICONS = { "Hide Message": EyeOffIcon, "Unhide Message": EyeIcon };
const CTRL_ICONS = { "Hide Message": ctrlGated(EyeOffIcon), "Unhide Message": ctrlGated(EyeIcon) };

/** When it shows: Hover buttons on Reqord Settings, or this plugin's own choice without that */
const hoverMode = (): string => choices.hover ?? settings.store.button ?? "ctrl";

migratePluginSettings("HideMessages", "CustomPluginHideMessages", "CustomHideMessages");

// Read while Discord is still loading, whether the plugin is on or not: the settings page lists them
setTimeout(() => void load(), 0);

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

let stops: (() => void)[] = [];

export default definePlugin({
    name: "HideMessages",
    description: "Hide messages, whole chats, or any message with a word in it.",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,
    // A chat has to be right before Discord draws it, not a moment after
    get startAt() { return early("HideMessages"); },

    settings,

    /** What is wrong right now, for Reqord Settings. Empty when nothing is */
    hubProblem: problem,

    /** The list, for the Messages page of Reqord Settings */
    hubList: { label: "Hidden", count: countHidden, Panel: HiddenPanel },

    /** One line for Reqord Settings: what is hidden right now */
    hubSummary() {
        const { messages, ranges, chats, words, offSearch } = stats();
        const hidden = [
            messages && plural(messages, "message"),
            ranges && plural(ranges, "range"),
            chats && plural(chats, "whole conversation"),
            words && plural(words, "word")
        ].filter(Boolean).join(", ");

        return [hidden && hidden + " hidden", offSearch && plural(offSearch, "chat") + " out of search"].filter(Boolean).join(", ");
    },

    /** For Show Hidden: whether it is showing what it hides for now, and a way to switch */
    hubShowing: isShowing,
    hubShow: show,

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
            // The line above a reply, when the message it answers is hidden
            find: "#{intl::REPLY_QUOTE_MESSAGE_NOT_LOADED}",
            replacement: {
                match: /function\((\i)\)\{(let \i,\{repliedAuthor:\i,baseAuthor:\i,baseMessage:\i,referencedMessage:\i,)/,
                replace: "function($1){$1=$self.quote($1);$2"
            }
        },
        {
            // Scrolling back goes past a long hidden stretch, rather than through it
            find: "Fetching messages for ${",
            noWarn: true,
            replacement: [
                {
                    match: /(url:\i\.\i\.MESSAGES\((\i)\),query:)(\{before:\i,after:\i,limit:\i,around:\i,preload:\i,feature:\i\})/,
                    replace: "$1$self.ask($2,$3)"
                },
                {
                    match: /fetchMessages\((\i)\)\{(?=let \i,\{channelId:\i,before:\i,after:\i,limit:\i,jump:\i,)/,
                    replace: "$&$1=$self.toLoad($1);"
                }
            ]
        },
        {
            // "+:heart:" reacts to the last message, which is the last one you can see
            find: "/^\\+:(.+?): *$/",
            all: true,
            noWarn: true,
            replacement: {
                match: /(\i\.\i\.getMessages\(\i\.id\))\.last\(\)/,
                replace: "$self.lastShown($1)"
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

    quote,
    ask,
    toLoad,
    lastShown,
    useNotIn,
    renderNotIn,
    notInChanged,
    notInSet,
    applyNotIn,
    clearNotIn,

    /** What is hidden is out of sight without any of these, so switching on never waits for a reload */
    patchesLive: () => true,

    messagePopoverButton: {
        icon: EyeOffIcon,
        render(message) {
            const mode = hoverMode();
            if (mode === "never") return null;

            const label = choiceFor(message);
            return {
                label,
                icon: (mode === "ctrl" || hidesButtons() ? CTRL_ICONS : ICONS)[label],
                message,
                channel: ChannelStore.getChannel(message.channel_id),
                onClick: () => choose(message)
            };
        }
    },

    /** Told by Cloud Sync that the saved copy was replaced */
    dataChanged: reload,

    async start() {
        // Choices there are no more: Shift became Ctrl, and "Same as right-click buttons" is what
        // Reqord Settings does by itself
        if (["shift", "menus"].includes(settings.store.button as string)) settings.store.button = "ctrl";

        startCtrlTracking("HideMessages");
        startSearchFill();
        stops = ["SEARCH_QUERY_TEXT_CLEAR", "SEARCH_MESSAGES_CLEAR_ALL"].map(event => listen(event, resetNotIn));

        await start();
    },

    stop() {
        stopCtrlTracking("HideMessages");
        stopSearchFill();
        resetNotIn();
        for (const one of stops) one();
        stops = [];

        stop();
    }
});
