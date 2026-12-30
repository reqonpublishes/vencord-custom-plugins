/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { get } from "@api/DataStore";
import { isPluginEnabled } from "@api/PluginManager";
import { Logger } from "@utils/Logger";
import { FluxDispatcher } from "@webpack/common";

import { truly } from "../_shared/answers";
import { guardButtons } from "../_shared/friends/buttons";
import { HIDE_KEY, moveFakes, Was } from "../_shared/friends/move";
import { FRIEND, INCOMING, nameOf, NONE, Part, problem as friendsProblem, realType, switchPart, takePart } from "../_shared/friends/people";
import { changed } from "../_shared/friends/refresh";
import type { Item } from "../_shared/Listed";
import { clearOldShare } from "../_shared/oldShare";
import { personOf } from "../_shared/people";
import { saved } from "../_shared/saved";
import { hidesNew, newWhileSharing } from "../_shared/share";
import { storeNamed } from "../_shared/stores";
import { settings } from "./settings";

/**
 * A hidden friend is still your friend, and a hidden request still waits for an answer. They only
 * show as nobody you know - see _shared/friends. Nothing is ever sent, and Show Hidden or switching
 * this off shows every one of them.
 */

const logger = new Logger("HideFriends");

interface Lists {
    /** userId -> what they were called when they were hidden */
    hidden: Record<string, string>;
    /** What they were then. For the phone, which goes by it */
    hiddenWas: Record<string, Was>;
    /** userId -> somebody whose friend request is hidden */
    dismissed: Record<string, string>;
}

const blank = (): Lists => ({ hidden: {}, hiddenWas: {}, dismissed: {} });
let lists = blank();

/** The lists as they were, while they are being read again: who is out of sight stays so meanwhile */
let previous: Lists | null = null;

/** Show Hidden: everybody is shown for now, with the plugin left on */
let showing = false;

// ---------------------------------------------------------------- who is hidden

const isOn = (which: "hidden" | "dismissed", id: string) => id in lists[which] || (!!previous && id in previous[which]);

/** Everybody who really asked to be your friend and has no answer yet */
function requests(): string[] {
    const all: Map<string, number> = truly("RelationshipStore", "getMutableRelationships") ?? new Map();
    return [...all].filter(([, type]) => type === INCOMING).map(([id]) => id);
}

/** Requests that came in while you share your screen, if Reqord Settings asks for those to be hidden */
const fresh = newWhileSharing(requests, () => changed());

export const isHidden = (id: string) => isOn("hidden", id);
export const isRequestHidden = (id: string) => isOn("dismissed", id) || (fresh.isNew(id) && realType(id) === INCOMING);

const part: Part = {
    rank: 2,

    people: () => new Set([
        ...Object.keys(lists.hidden), ...Object.keys(lists.dismissed),
        ...Object.keys(previous?.hidden ?? {}), ...Object.keys(previous?.dismissed ?? {}),
        ...hidesNew() ? requests() : []
    ]),

    as: (id, real) => !showing && ((real === FRIEND && isHidden(id)) || (real === INCOMING && isRequestHidden(id))) ? NONE : null,

    /** Not a friend any more, or not asking any more: what was hidden is over, and the next is something new */
    news(id, event) {
        const real = realType(id);

        if (event !== "RELATIONSHIP_UPDATE") fresh.forget(id);
        if ((isOn("hidden", id) && real !== FRIEND) || (isOn("dismissed", id) && real !== INCOMING)) takeOff(id);
    },

    /** Add Friend on somebody who already is one. They come back instead */
    add(id) {
        if (showing || !isHidden(id) || realType(id) !== FRIEND) return false;

        unhide(id);
        return true;
    }
};
takePart(part);

// ---------------------------------------------------------------- persistence

const disk = saved<Partial<Lists>>({
    key: HIDE_KEY,
    logger,
    async read() {
        await moveFakes();
        return get(HIDE_KEY);
    },
    take(stored) {
        for (const name of ["hidden", "hiddenWas", "dismissed"] as const) lists[name] = { ...stored[name], ...lists[name] } as any;
    },
    current: () => lists,
    clear() {
        previous ??= lists;
        lists = blank();
    }
});

/** What is wrong right now, for Reqord Settings. Empty when nothing is */
export const problem = () => disk.problem() || friendsProblem();

export async function load() {
    await disk.load();

    // Each is the person's id and what they were
    await clearOldShare("HideFriends_Known", logger, keys => void takeOff(...keys.map(key => key.split(":")[0])));

    previous = null;
    changed();
}

/** What is saved was replaced by a sync */
export function reload() {
    disk.invalidate();
    void load();
}

// ---------------------------------------------------------------- hiding and showing

/** Change what the lists say about these people. Hands back how to undo exactly that */
function edit(ids: string[], run: (id: string) => void) {
    const names = ["hidden", "hiddenWas", "dismissed"] as const;
    const before = ids.map(id => names.map(name => lists[name][id]));

    const done = () => {
        disk.save();
        changed();
    };

    ids.forEach(run);
    done();

    return () => {
        ids.forEach((id, i) => names.forEach((name, j) => {
            if (before[i][j] === undefined) delete lists[name][id];
            else (lists[name] as any)[id] = before[i][j];
        }));
        done();
    };
}

/** A friend, or somebody who asked to be one */
export function hide(...ids: string[]) {
    return edit(ids, id => {
        const type = realType(id);

        if (type === INCOMING) lists.dismissed[id] = nameOf(id);
        if (type !== FRIEND) return;

        lists.hidden[id] = nameOf(id);
        lists.hiddenWas[id] = {
            type,
            nickname: truly("RelationshipStore", "getNickname", id) ?? null,
            since: truly("RelationshipStore", "getSince", id) ?? null
        };
    });
}

const takeOff = (...ids: string[]) => edit(ids, id => {
    for (const from of [lists, previous]) {
        delete from?.hidden[id];
        delete from?.hiddenWas[id];
        delete from?.dismissed[id];
    }
});

export function unhide(...ids: string[]) {
    fresh.know(...ids);
    return takeOff(...ids);
}

/** Every friend at once */
export const hideAll = () => hide(...((truly("RelationshipStore", "getFriendIDs") ?? []) as string[]).filter(id => !isHidden(id)));

/** Show Hidden, and Hide Again */
export function show(next: boolean) {
    if (!running || next === showing) return;

    showing = next;
    changed();
    paintImplicit();
}

export const isShowing = () => showing;

// ---------------------------------------------------------------- the list of them

/** Every friend, then every request, with the ones that are only hidden for the share first */
export const listed = () => [...new Set([...Object.keys(lists.hidden), ...requests().filter(isRequestHidden), ...Object.keys(lists.dismissed)])];

/** Somebody hidden as the list shows them */
export function infoOf(id: string): Item {
    const { name, tag, image } = personOf(id, lists.hidden[id] ?? lists.dismissed[id]);
    const isFriend = id in lists.hidden;

    const detail = [
        tag,
        !isFriend && "Friend request",
        !isFriend && !(id in lists.dismissed) && "Until you stop sharing",
        realType(id) !== (isFriend ? FRIEND : INCOMING) && "Not on this account"
    ];
    return { id, name, image, detail: detail.filter(Boolean).join(" · ") };
}

// ---------------------------------------------------------------- the Implicit tab

/**
 * Vencord's ImplicitRelationships adds a tab to the Friends page with the people you talk to
 * without being friends. That says about as much as the friends list, so it can be hidden too.
 */
const TAB = "#implicit-tab-label { display: none !important; }";

/** Whether there is such a tab to hide */
export const hasImplicit = () => isPluginEnabled("ImplicitRelationships");

let styleEl: HTMLStyleElement | null = null;

/** Follows the setting, Show Hidden, and whether the plugin is on */
export function paintImplicit() {
    const hidden = running && !showing && settings.store.hideImplicit;

    if (!hidden) {
        styleEl?.remove();
        styleEl = null;
        return;
    }
    if (styleEl) return;

    const style = styleEl = document.createElement("style");
    style.textContent = TAB;

    // Discord's page may still be on its way
    if (document.documentElement) document.documentElement.append(style);
    else document.addEventListener("DOMContentLoaded", () => styleEl === style && document.documentElement.append(style), { once: true });

    // Standing on it, its list would stay on screen with no tab selected
    if (storeNamed("FriendsStore")?.getState?.().section === "IMPLICIT") {
        FluxDispatcher.dispatch({ type: "FRIENDS_SET_SECTION", section: "ALL" } as any);
    }
}

// ---------------------------------------------------------------- on and off

let running = false;

export function start() {
    running = true;
    showing = false;

    guardButtons();
    switchPart(part, true);
    fresh.start();
    paintImplicit();

    if (disk.isLoaded()) changed();
    else void load();
}

export function stop() {
    running = false;
    showing = false;

    fresh.stop();
    switchPart(part, false);
    paintImplicit();
    changed();
}
