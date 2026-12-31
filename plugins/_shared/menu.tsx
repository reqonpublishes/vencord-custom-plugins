/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { Menu, React } from "@webpack/common";

import { choices } from "./choices";
import { EyeOffIcon, IconComponent, WandIcon } from "./icons";
import { hidesButtons } from "./share";
import { remember } from "./undo";

/**
 * The one group all of these plugins put their menu entries in.
 *
 * Each plugin adds its own entries without knowing about the others, and left to that they
 * land wherever each happened to put them. So they share a group, found by its key, and each
 * entry carries a number saying where it belongs.
 *
 * Inspecting comes first and stays as it is, since it is the one used most. Hiding and faking
 * each fold into one entry - Hide Options, Fake Options - that opens to the rest, so the menu
 * stays short. The group sits above Discord's last one (Copy ID, View Avatar), not under it.
 */
const GROUP = "vc-local-plugins";

/** The kinds, in the order they show, the place numbers each takes, and what each folds into */
const KINDS: { below: number; id?: string; label?: string; icon?: IconComponent; }[] = [
    { below: 10 },
    { below: 35, id: "hide", label: "Hide Options", icon: EyeOffIcon },
    { below: Infinity, id: "fake", label: "Fake Options", icon: WandIcon }
];

const kindOf = (rank: number) => KINDS.findIndex(({ below }) => rank < below);

let ctrl = false;

// Whichever press opened the menu, whether a right click or a click on a "..." button. Read
// in the capture phase so it is known before Discord starts building the menu. A press inside
// a menu that is already open is choosing an entry, not opening one: reading it would take the
// entries away the moment Ctrl is let go, under the pointer that is about to click them.
const noteCtrl = (event: MouseEvent) => {
    if ((event.target as Element | null)?.closest?.('[role="menu"]')) return;
    ctrl = event.ctrlKey;
};
window.addEventListener("contextmenu", noteCtrl, true);
window.addEventListener("mousedown", noteCtrl, true);

/** Whether right-click entries show in the menu being opened, as chosen on Reqord Settings */
export function menusShow() {
    // On a shared screen a menu full of Hide and Fake entries says what this client is
    // doing as plainly as the lists would have. They are left out unless Ctrl is held,
    // which is a thing a viewer cannot see being done.
    if (hidesButtons() && !ctrl) return false;
    return choices.menus === "always" || (choices.menus === "ctrl" && ctrl);
}

/** Whether a menu entry, or any group or list around it, holds an entry with one of these ids */
export function holds(node: any, test: (id: string) => boolean): boolean {
    if (!node) return false;
    if (Array.isArray(node)) return node.some(kid => holds(kid, test));

    const id = node.props?.id;
    if (typeof id === "string" && test(id)) return true;

    const kids = node.props?.children;
    return typeof kids === "object" && holds(kids, test);
}

/** Discord's closing group - Copy ID, View Avatar, View Icon, Copy Server Info - which ours sit above */
const TAIL = ["view-avatar", "vc-copy-user-url", "view-icon", "view-banner", "copy-server-info"];
export const isTail = (node: any) => holds(node, id => id.startsWith("devmode-copy-id") || TAIL.includes(id));

/** Where an entry of ours belongs, read off its key: `kind|rank:...` for an entry, `fold-kind` for a folder */
function placeOf(item: any): { kind: number; rank: number; } {
    const key = String(item?.key ?? "");
    if (key.startsWith("fold-")) return { kind: Number(key.slice(5)), rank: -1 };

    const [kind, rest = ""] = key.split("|");
    return { kind: Number(kind) || 0, rank: parseInt(rest, 10) || 0 };
}

const order = (item: any) => {
    const { kind, rank } = placeOf(item);
    return kind * 1e6 + rank;
};

/** Put entries into a list, each before the first one that belongs after it */
function insert(list: any[], items: any[]) {
    for (const item of items) {
        const at = list.findIndex(other => order(other) > order(item));
        if (at === -1) list.push(item);
        else list.splice(at, 0, item);
    }
}

/**
 * The menus a message has: Discord's own, and the one Vencord's FullSearchContext opens on what a
 * search found. That one goes by the name of the "..." menu over a message, which stays as it is.
 */
export const onMessages = (add: NavContextMenuPatchCallback): Record<string, NavContextMenuPatchCallback> => ({
    "message": add,
    "message-actions": (children, props) => {
        if (props?.isFullSearchContextMenu) add(children, props);
    }
});

/** One entry, with its icon on both sides of the label the way Discord draws its own */
export const entry = (id: string, label: string, icon: IconComponent, action: () => void, danger?: boolean) => (
    <Menu.MenuItem
        id={id}
        key={id}
        label={label}
        color={danger ? "danger" : undefined}
        icon={icon}
        leadingAccessory={{ type: "icon", icon }}
        action={action}
    />
);

/** One for something Ctrl+Z takes back. What it runs hands back how */
export const undoable = (id: string, label: string, icon: IconComponent, run: () => () => void, danger?: boolean) =>
    entry(id, label, icon, () => remember(label, run()), danger);

/**
 * Put entries into the shared group, in order.
 *
 * Lower numbers sit higher: inspecting under 10, hiding under 35, faking after. Taking
 * something back sits straight under the thing that added it.
 */
export function place(children: any[], rank: number, ...items: any[]) {
    if (!menusShow()) return;

    let group = children.find(child => child?.key === GROUP);

    if (!group) {
        group = <Menu.MenuGroup key={GROUP}>{[]}</Menu.MenuGroup>;

        // above Discord's closing group, or else last
        const at = children.findIndex(isTail);
        if (at === -1) children.push(group);
        else children.splice(at, 0, group);
    }

    const list: any[] = group.props.children;
    if (!Array.isArray(list)) return void children.push(...items);

    const kind = kindOf(rank);
    const { id, label, icon: Icon } = KINDS[kind];
    const keyed = items
        .filter(Boolean)
        .map((item, i) => React.cloneElement(item, { key: `${kind}|${rank}:${i}:${item.key ?? item.props?.id ?? ""}` }));

    if (!label || !Icon) return void insert(list, keyed);

    const folder = list.find(item => item?.key === `fold-${kind}`);
    if (folder) return void insert(folder.props.children, keyed);

    // Its own entry even for a single option: the menu reads the same every time
    const inside: any[] = [];
    insert(inside, keyed);
    insert(list, [
        <Menu.MenuItem
            key={`fold-${kind}`}
            id={`vc-local-${id}`}
            label={label}
            icon={Icon}
            leadingAccessory={{ type: "icon", icon: Icon }}
        >
            {inside}
        </Menu.MenuItem>
    ]);
}
