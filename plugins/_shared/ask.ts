/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { confirmAction } from "@utils/discord";
import { Logger } from "@utils/Logger";

const logger = new Logger("AskFirst");

/**
 * Ask before doing something there is no way back from, in Discord's own window for it.
 *
 * For what cannot be undone, not for everything: one that Ctrl+Z takes back should just happen.
 */
export function askFirst({ title, text, confirm, run }: {
    title: string;
    /** what is lost, and what is not */
    text: string;
    /** what the button does, rather than "OK" */
    confirm: string;
    run(): void;
}) {
    confirmAction({
        title,
        subtitle: text,
        confirmText: confirm,
        cancelText: "Cancel",
        onConfirm: run
    }).catch(e => logger.error(`Could not do "${confirm}"`, e));
}
