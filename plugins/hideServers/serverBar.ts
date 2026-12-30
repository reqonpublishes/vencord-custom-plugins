/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { remade } from "../_shared/answers";

type Gone = (guildId: string) => boolean;

/**
 * Your servers and folders, as the server bar draws them, without the hidden servers.
 *
 * Discord keeps them as a tree, and the bar gets a copy of it. The order you see on your other
 * devices is saved from Discord's own, which stays whole: a hidden server keeps its place and its
 * folder, whatever you move around it.
 */
export const barWithout = (version: () => number, gone: Gone) => remade(version, tree => {
    const nodes: Record<string, any> = {};

    function keep(node: any): any[] {
        if (node.type === "guild") {
            if (gone(node.id)) return [];
        } else {
            const children = node.children.flatMap(keep);
            // A folder with nothing left in it would be an empty box
            if (!children.length && node.children.length) return [];
            if (children.length !== node.children.length) node = { ...node, children };
        }

        nodes[node.id] = node;
        return [node];
    }

    const children = tree.root.children.flatMap(keep);
    if (Object.keys(nodes).length === Object.keys(tree.nodes).length) return tree;

    return Object.assign(Object.create(Object.getPrototypeOf(tree)), tree, {
        root: { ...tree.root, children },
        nodes,
        version: tree.version + version()
    });
});

/** The same servers as a list of folders, which is what the "new" markers on the bar count through */
export const foldersWithout = (version: () => number, gone: Gone) => remade(version, folders => {
    if (!folders.some((folder: any) => folder.guildIds.some(gone))) return folders;

    return folders.flatMap((folder: any) => {
        const guildIds = folder.guildIds.filter((id: string) => !gone(id));
        return guildIds.length ? [{ ...folder, guildIds }] : [];
    });
});
