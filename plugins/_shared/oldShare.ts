/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { delMany, getMany } from "@api/DataStore";
import { Logger } from "@utils/Logger";

/**
 * What the versions before this one kept about screen shares.
 *
 * They put what turned up during a share on the same list as what you hid yourself, with a note of
 * which those were. Anything still on that note is given to `show`, and then the note is deleted.
 */
export async function clearOldShare(key: string, logger: Logger, show: (ids: string[]) => void) {
    const keys = [key, key + "_Lent"];

    try {
        const [known, lent] = await getMany<string[] | undefined>(keys);
        if (known === undefined && lent === undefined) return;

        if (Array.isArray(lent) && lent.length) show(lent);
        await delMany(keys);
    } catch (e) {
        // Still there, so the next start tries again
        logger.error("Could not clear what an older version kept", e);
    }
}
