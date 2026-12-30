/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { chooseFile } from "@utils/web";
import { useState } from "@webpack/common";

import { say } from "../_shared/say";
import { keep } from "./images";

export const isLink = (text?: string) => !!text && /^https?:\/\//.test(text);

/** Taking a picture from this computer: picked, dropped or pasted */
export function usePicture(kind: "avatar" | "banner", onChange: (picture: string) => void) {
    const [isBusy, setBusy] = useState(false);
    const [isOver, setOver] = useState(false);

    async function take(file?: File | null) {
        if (!file) return;

        setBusy(true);
        try {
            onChange(await keep(file, kind));
        } catch {
            say("Could not use that picture", "critical");
        } finally {
            setBusy(false);
        }
    }

    const pick = async () => take(await chooseFile("image/png,image/jpeg,image/gif,image/webp"));

    return {
        isBusy,
        isOver,
        pick,
        /** For what is clicked, dropped on or pasted into */
        target: {
            onClick: pick,
            onDragOver: (event: any) => {
                event.preventDefault();
                setOver(true);
            },
            onDragLeave: () => setOver(false),
            onDrop: (event: any) => {
                event.preventDefault();
                setOver(false);
                void take(event.dataTransfer.files[0]);
            },
            onPaste: (event: any) => {
                const { files, getData } = event.clipboardData;
                const text = getData.call(event.clipboardData, "text").trim();
                if (files.length) void take(files[0]);
                else if (isLink(text)) onChange(text);
            }
        }
    };
}
