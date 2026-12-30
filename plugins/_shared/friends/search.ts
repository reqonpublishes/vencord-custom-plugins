/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Have Discord's user search forget a friend who does not show as one.
 *
 * Search keeps its own copy of everybody, and is told about a person by sending only what is true:
 * that they are a friend, and your nickname for them. Whatever is left out it fills in from what it
 * had, so somebody hidden would stay a friend there, nickname and all. Saying outright that they
 * are not one, with a nickname that matches nothing, is what makes it let go.
 *
 * For whichever of the two plugins is on, and only once when both are.
 */
export const searchPatch = (predicate?: () => boolean) => ({
    find: "SearchContextManager: No webworker initialized",
    predicate,
    replacement: {
        match: /(\i\.\i\.isFriend\(\i\.id\))&&\((\i)\.isFriend=!0,\2\.friendNickname=\i\.\i\.getNickname\(\i\.id\)\)/,
        replace: '$&,!$1&&($2.isFriend=!1,$2.friendNickname="")'
    }
});
