/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */


import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { User } from "@vencord/discord-types";

import { early } from "../_shared/atLoad";
import { listen, lookAt } from "../_shared/events";
import { ProfileIcon } from "../_shared/icons";
import { entry, place } from "../_shared/menu";
import { myId } from "../_shared/people";
import { hasStarted, onceStarted } from "../_shared/stores";
import { startHealing, stopHealing } from "./heal";
import { forgetUnused, preload, whenReady } from "./images";
import { openInspect } from "./InspectModal";
import * as presence from "./presence";
import { ProfileList } from "./ProfileList";
import * as rewrite from "./rewrite";
import { loadWhole } from "./steal";
import { asRecord, editedIds, load, lookFor, onChange, presetCalled, problem, reload, revert, setInSwitcher, setLook, tell, wornPreset } from "./store";

const settings = definePluginSettings({
    list: {
        type: OptionType.COMPONENT,
        component: ProfileList
    },
    // Parts of a profile that Steal leaves out, picked in the Presets tab
    stealSkip: { type: OptionType.CUSTOM, default: [] as string[] },
    // Favorites in the Collectibles tab, as ids of the shop
    favourites: { type: OptionType.CUSTOM, default: {} as Record<string, string[]> }
});

const userMenu: NavContextMenuPatchCallback = (children, { user }: { user?: User; }) => {
    if (user?.id) place(children, 6, entry("vc-cip-inspect", "Inspect Profile", ProfileIcon, () => openInspect(user.id)));
};

/**
 * Your own full profile, while you wear a look.
 *
 * Discord only asks for it when you open your profile - not for the popout from your avatar
 * (measured) - so after a restart the popout has no profile for the look to land on: no bio,
 * badges or colours. Asked for once here instead, the same request opening it makes.
 */
function loadMine() {
    const me = myId();
    if (me && lookFor(me) && !rewrite.profileLoaded(me)) void loadWhole(me);
}

/** Every picture any changed profile or preset uses */
function picturesInUse() {
    const { profiles, presets } = asRecord();
    return [...Object.values(profiles), ...Object.values(presets)].flatMap(look => [look.avatar, look.banner]);
}

/** Pictures nothing uses any more are let go - a little after the last change, not on every one */
let tidying: ReturnType<typeof setTimeout> | undefined;
function tidyPictures() {
    clearTimeout(tidying);
    tidying = setTimeout(() => void forgetUnused(picturesInUse()), 5000);
}

function show() {
    rewrite.redrawProfiles();
    presence.redrawPresence();
}

// A picture kept on this computer shows once it has been read
whenReady(tell);

// Read while Discord is still loading, whether the plugin is on or not: the settings page lists them
const ready = new Promise<void>(resolve => setTimeout(() => resolve(load().then(() => preload(picturesInUse()))), 0));

/** What to undo on stopping */
let undo: (() => void)[] = [];

/** Whether it runs. What it changes in Discord's own code stays there after a stop */
let active = false;

export default definePlugin({
    name: "InspectProfiles",
    description: "Change how any profile looks, or copy one and wear it",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,
    dependencies: ["UserSettingsAPI"],

    // Before Discord draws anybody, so nobody shows as they really are for a moment first
    get startAt() { return early("InspectProfiles"); },

    settings,

    patches: [
        {
            // Where every user picture and banner address is built. Each answers with the chosen
            // address first, so a picture from anywhere draws everywhere Discord draws one.
            find: "getGuildMemberAvatarURLSimple:",
            replacement: [
                {
                    // the avatar
                    // the default size became a plain number in the November 2026 rspack build
                    match: /(function \i\((\i)\)\{)(let \i=arguments\.length>1&&void 0!==arguments\[1\]&&arguments\[1\],\i=arguments\.length>2&&void 0!==arguments\[2\]\?arguments\[2\]:(?:\i\.\i|\d+),\i=arguments\.length>3)/,
                    replace: "$1{const vcIP=$self.avatarFor($2);if(vcIP)return vcIP;}$3"
                },
                {
                    // a server avatar, which a card shows over the plain one
                    match: /(function \i\((\i)\)\{)(let\{userId:\i,avatar:\i,guildId:\i\}=\2)/,
                    replace: "$1{const vcIP=$self.avatarFor({id:$2.userId});if(vcIP)return vcIP;}$3"
                },
                {
                    // the banner
                    match: /(function \i\((\i)\)\{)(let \i,\{id:\i,banner:\i,canAnimate:\i,size:\i\}=\2;)/,
                    replace: "$1{const vcIP=$self.bannerFor($2);if(vcIP)return vcIP;}$3"
                },
                {
                    // a server banner
                    match: /(function \i\((\i)\)\{)(let \i,\{id:\i,guildId:\i,banner:\i,canAnimate:)/,
                    replace: "$1{const vcIP=$self.bannerFor($2);if(vcIP)return vcIP;}$3"
                }
            ]
        },
        {
            // The tabs of the full profile. Your own always has Board and Wishlist, to edit them;
            // while you wear a look, it gets the tabs the look's owner has instead.
            find: 'location:"UserProfileModalV2Tabs"',
            replacement: {
                match: /(\i)=(\i)\.id===(\i)\?\.id,(\i)=(\i)\(\2\.id\)/,
                replace: "$1=$2.id===$3?.id&&!$self.wearing($2.id),$4=!$self.boardFromLook($2.id)&&$5($2.id)"
            }
        },
        {
            // Switch Accounts. A preset you put there is a row of its own; choosing it wears the
            // preset rather than logging in, and its X takes it off the list rather than
            // forgetting an account. Choosing yourself while wearing a look takes it off.
            find: '"MultiAccountActionCreators"',
            replacement: [
                {
                    // a named function before the November 2026 rspack build, a method of the exports since
                    match: /((?:function \i|\i:function)\((\i),\i,\i\)\{)(\i\.log\(`Switching account to )/,
                    replace: "$1if($self.switchTo($2))return Promise.resolve();$3"
                },
                {
                    match: /((?:function \i|\i:function)\((\i)\)\{)(\i\.\i\.dispatch\(\{type:"MULTI_ACCOUNT_REMOVE_ACCOUNT")/,
                    replace: "$1if($self.removeFromSwitcher($2))return;$3"
                }
            ]
        },
        {
            // The account menu's Switch Accounts list. Discord ticks the row with your id and
            // will not switch to it; while you wear a preset the tick is the preset's, and your
            // own row is the way back.
            find: 'navId:"switch-accounts-submenu"',
            replacement: [
                {
                    match: /(\i)=(\i)\.id===(\i)\?\.id(,\i=\i\.tokenStatus===)/,
                    replace: "$1=$self.isActiveRow($2.id,$3?.id)$4"
                },
                {
                    match: /\((\i)=(\i)\.id\)!==(\i)\?\.id&&\(/,
                    replace: "!$self.isActiveRow($1=$2.id,$3?.id)&&("
                }
            ]
        },
        {
            // Manage Accounts: the same, for its "Active account" label and Switch button
            find: ".MULTI_ACCOUNTS_LIST),",
            replacement: {
                match: /(\i=\i&&)(\i)\?\.id===(\i)\.id(,\i=\i\.tokenStatus===)/,
                replace: "$1$self.isActiveRow($3.id,$2?.id)$4"
            }
        },
        // A bot's "..." menu is not told whose profile it is on, so it could not offer Inspect
        // or Steal. The user is handed to it - for app bots, and for system accounts like
        // Discord's own, which have a menu of their own.
        ...["user-bot-profile-overflow-menu", "non-user-bot-profile-overflow-menu"].map(navId => ({
            find: `navId:"${navId}"`,
            // the second uses what the first puts in: without it, opening the menu would crash
            group: true,
            replacement: [
                {
                    match: /(\{user:(\i),(?:guildId:\i,)?viewProfileItem:\i(?:,\i:\i)*\}=\i,)/,
                    replace: "$1vcBotUser=$2,"
                },
                {
                    match: new RegExp(`navId:"${navId}",`),
                    replace: "$&user:vcBotUser,"
                }
            ]
        })),
        {
            // Member Since on a profile, which works the day out from the id rather than reading
            // it off the user - so the day chosen has to be answered here as well.
            find: /textClassName:\i,tooltipDelay:\i\}=\i/,
            replacement: {
                match: /(\i\.default\.extractTimestamp\((\i)\))/,
                replace: "$self.joinedAt($2,$1)"
            }
        }
    ],

    avatarFor: rewrite.avatarFor,
    bannerFor: rewrite.bannerFor,
    joinedAt: rewrite.joinedAt,

    /** A Switch Accounts row was chosen. True when it was ours to handle, so nothing logs in */
    switchTo(accountId: string) {
        if (!active) return false;
        const me = myId();
        if (!me) return false;

        const name = rewrite.presetForAccount(accountId);
        if (name) {
            const look = presetCalled(name);
            if (!look) return false;

            setLook(me, look);
            return true;
        }

        if (accountId === me && lookFor(me)) {
            revert(me);
            return true;
        }

        return false;
    },

    /** Which Switch Accounts row is ticked: the preset you wear, rather than the account wearing it */
    isActiveRow(rowId: string, meId?: string) {
        const worn = active && meId ? wornPreset(meId) : undefined;
        return worn ? rowId === rewrite.presetAccountId(worn) : rowId === meId;
    },

    /** A preset row's X: off the list, the preset itself kept */
    removeFromSwitcher(accountId: string) {
        const name = active && rewrite.presetForAccount(accountId);
        if (!name) return false;

        setInSwitcher(name, false);
        return true;
    },

    /** Whether you are wearing a look - your profile then shows the tabs anyone else's would */
    wearing(userId: string) {
        return active && userId === myId() && !!lookFor(userId);
    },

    /** Whether the look you wear decides the Board: shown only when it has something on it */
    boardFromLook(userId: string) {
        return active && userId === myId() && lookFor(userId)?.widgets !== undefined;
    },

    /** What is wrong right now, for Reqord Settings. Empty when nothing is */
    hubProblem: () => problem() || rewrite.problem() || presence.problem(),

    /** How many are changed, for Reqord Settings */
    hubStatus: () => editedIds().length,

    /** Told by Cloud Sync that the saved copy was replaced */
    dataChanged: reload,

    // For Bookmarks, so it never writes down a name or picture that was changed here
    realUser: rewrite.realUser,

    contextMenus: {
        "user-context": userMenu,
        "user-profile-actions": userMenu,
        "user-profile-overflow-menu": userMenu,
        // A bot's popout - Discord's own account among them - has a "..." menu of its own
        "user-bot-profile-overflow-menu": userMenu,
        "non-user-bot-profile-overflow-menu": userMenu
    },

    start() {
        active = true;
        rewrite.startRewriting();
        presence.startPresence();
        void ready.then(() => active && show());

        // Discord is busiest just after it connects, so your own profile is asked for a moment later
        const loadSoon = () => void setTimeout(() => active && loadMine(), 3000);
        if (hasStarted()) loadMine();
        onceStarted(() => active && startHealing());

        undo = [
            listen("CONNECTION_OPEN", loadSoon),
            onChange(() => {
                show();
                tidyPictures();
                loadMine();
            }),
            // Dragging in Switch Accounts reorders the saved accounts by place in the list - and the
            // presets are only in the list shown. A drag that touches one of them is let go of here,
            // before it can shuffle the real accounts by places they do not have.
            lookAt(({ type, from, to }) => type === "MULTI_ACCOUNT_MOVE_ACCOUNT" && Math.max(from, to) >= rewrite.realAccountCount())
        ];
    },

    stop() {
        active = false;
        for (const run of undo) run();
        undo = [];
        rewrite.stopRewriting();
        presence.stopPresence();
        stopHealing();
    }
});
