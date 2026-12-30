/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { findGroupChildrenByChildId, NavContextMenuPatchCallback } from "@api/ContextMenu";
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { Channel, User } from "@vencord/discord-types";
import { findStoreLazy } from "@webpack";
import { FluxDispatcher, Menu, React, UserStore } from "@webpack/common";

import { BookmarkIcon, BookmarkOffIcon } from "../_shared/icons";
import { isTail, menusShow, undoable } from "../_shared/menu";
import { onFriendsPage } from "../_shared/places";
import { say } from "../_shared/say";
import { hidesButtons, onShare } from "../_shared/share";
import { redraw } from "../_shared/stores";
import { BookmarkList } from "./BookmarkList";
import { filterRows, useVersion } from "./rows";
import { add, count, isBookmarked, load, problem, refresh, remove } from "./store";

const FriendsStore: any = findStoreLazy("FriendsStore");

const settings = definePluginSettings({
    list: {
        type: OptionType.COMPONENT,
        component: BookmarkList
    }
});

let running = false;
let refreshing: ReturnType<typeof setInterval> | undefined;
let unwatch: (() => void) | undefined;

/** A share starting or ending: the tab goes or comes back, and you are moved off it if you were on it */
function onShared() {
    if (hidesButtons()) leaveTab();
    redrawFriends();
}

/** Whether the tab is what the Friends page has open. That is remembered while you are elsewhere */
const isTabPicked = () => FriendsStore.getState().section === SECTION;

/** Standing on the tab as it goes would leave its page up with no tab selected */
function leaveTab() {
    if (isTabPicked()) FluxDispatcher.dispatch({ type: "FRIENDS_SET_SECTION", section: "ALL" } as any);
}

/** The Friends page keeps its tabs until something it listens to changes, and that is who your friends are */
const redrawFriends = () => redraw("RelationshipStore", "FriendsStore");

/** The id of the tab, as Discord keeps track of which one is open */
const SECTION = "BOOKMARKED";

/** Who a menu is about: the person it was opened on, or the other side of a DM */
const whoIs = (user?: User, channel?: Channel) => user ?? (channel?.isDM() ? UserStore.getUser(channel.recipients[0]) : null);

const menu: NavContextMenuPatchCallback = (children, { user, channel }: { user?: User; channel?: Channel; }) => {
    // A shared screen should not show who is worth keeping within reach
    if (hidesButtons()) return;

    const person = whoIs(user, channel);
    if (!person || person.id === UserStore.getCurrentUser()?.id) return;

    const isSaved = isBookmarked(person.id);

    // On the tab itself Remove Bookmark is the one thing you came to do, so it is always there
    const onTab = isSaved && isTabPicked() && onFriendsPage();
    if (!onTab && !menusShow()) return;

    // Said, as nothing on the screen shows it
    const item = isSaved
        ? undoable("vc-bm-toggle", "Remove Bookmark", BookmarkOffIcon, () => (say("Bookmark removed"), remove(person.id)))
        : undoable("vc-bm-toggle", "Bookmark", BookmarkIcon, () => (say("Bookmarked"), add(person)));

    // Beside Discord's own ways of keeping somebody close: under Add to Favorites on a DM,
    // under Message on a person. Only where neither is there does it get a group of its own.
    for (const id of NEIGHBOURS) {
        const group = findGroupChildrenByChildId(id, children);
        const at = group?.findIndex(child => child?.props?.id === id) ?? -1;
        if (group && at !== -1) return void group.splice(at + 1, 0, item);
    }

    // Still above the other plugins' groups and Discord's closing one (Copy ID, View Avatar)
    const group = <Menu.MenuGroup key="vc-bm-group">{item}</Menu.MenuGroup>;
    const at = children.findIndex(child => /^vc-(local-plugins|cfmod)/.test(String(child?.key ?? "")) || isTail(child));
    if (at === -1) children.push(group);
    else children.splice(at, 0, group);
};

/** The entries Bookmark goes straight under, the first one found */
const NEIGHBOURS = ["favorite-channel", "message-user"];

export default definePlugin({
    name: "Bookmarks",
    description: "Bookmark people and find them under Friends",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    settings,

    patches: [
        {
            // The tabs along the top of the Friends page. Ours goes in straight after Pending.
            find: "#{intl::FRIENDS_SECTION_ONLINE}),className:",
            replacement: [
                {
                    match: /className:(\i\.\i)\},\{id:(\i\.\i)\.SUGGESTIONS,show:/,
                    replace: "className:$1},{id:$self.SECTION,show:$self.tabShown(),className:$1,content:\"Bookmarked\",announceName:\"Bookmarked\"},{id:$2.SUGGESTIONS,show:"
                },
            ]
        },
        {
            // The list every tab but Add Friend shares. Ours is drawn by it too, from the
            // bookmarks, so it looks and behaves exactly like All and Pending - see rows.ts.
            find: "Unexpected pending friend requests section index",
            replacement: [
                {
                    // each tab starts with an empty search; Discord only lists its own tabs,
                    // and a tab with no entry reads as one being searched
                    match: /(for\(let (\i) of Object\.values\(\i\.\i\)\)(\i)\[\2\]="";)/,
                    replace: "$1$3[$self.SECTION]=\"\";"
                },
                {
                    // the rows of the open tab
                    match: /(\i)=(\i\.useMemo)\(\(\)=>(\i)\.filter\((\i),(\i)\[\4\]\),\[\3,\5,\4\]\)/,
                    replace: "$1=$2(()=>$self.filterRows($3,$4,$5[$4]),[$3,$5,$4,$self.useVersion()])"
                },
                {
                    // the count above them: "Bookmarked — 12"
                    match: /(function\(\i,(\i),\i,\i\)\{switch\(\i\)\{)(case \i\.\i\.ONLINE:return)/,
                    replace: "$1case $self.SECTION:return $self.title($2);$3"
                }
            ]
        },
        {
            // The picture a tab shows with nobody in it. Ours has one of its own words.
            find: '"FriendsEmptyState: Invalid empty state"',
            replacement: {
                match: /(case"SECTION_NO_RESULTS":return (\i)\.SECTION_NO_RESULTS;)(default:throw)/,
                replace: "$1case $self.SECTION:return $self.empty($2.SECTION_ONLINE);$3"
            }
        },
        {
            // A row's ... button. A friend's opens calls and Remove Friend; a bookmark may not
            // be a friend at all, so it opens the menu right-clicking the row opens.
            find: "peopleListItemRef=",
            replacement: {
                match: /handleOpenActionsMenu=(\i)=>\{/,
                replace: "handleOpenActionsMenu=$1=>{if(this.props.vcBookmark)return void this.peopleListItemRef.current?.handleContextMenu?.($1,this.props.user);"
            }
        }
    ],

    SECTION,

    /**
     * Whether the tab is there. The tab is part of Discord's page for as long as the window
     * lives, so switching the plugin off cannot take it out - it is asked each time instead.
     */
    tabShown() {
        return running && !hidesButtons();
    },

    /** What is wrong right now, for Reqord Settings. Empty when nothing is */
    hubProblem: problem,

    /** How many there are, for Reqord Settings */
    hubStatus: count,

    filterRows: (rows: any, section: string, query: string) => filterRows(rows, section, query, SECTION),
    useVersion,

    title: (n: number) => `Bookmarked — ${n}`,

    /** Discord's own picture for an empty tab, with words of ours under it */
    empty(base: any) {
        if (!base) return base;
        return {
            ...base,
            renderContent: () => {
                const shown = base.renderContent?.();
                const note = "Right-click someone and choose Bookmark";
                return React.isValidElement(shown) ? React.cloneElement(shown as any, { note }) : note;
            }
        };
    },

    contextMenus: {
        "user-context": menu,
        "user-profile-actions": menu,
        "user-profile-overflow-menu": menu
    },

    async start() {
        running = true;
        unwatch = onShare(onShared);
        redrawFriends();

        await load();
        // Switched off again meanwhile
        if (!running) return;

        refresh();
        clearInterval(refreshing);
        refreshing = setInterval(refresh, 5 * 60_000);
    },

    stop() {
        running = false;
        clearInterval(refreshing);

        unwatch?.();
        leaveTab();
        redrawFriends();
    }
});
