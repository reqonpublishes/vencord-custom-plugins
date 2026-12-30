/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Modal } from "@webpack/common";
import type { ComponentProps } from "react";

import { Art } from "./art";
import { cl } from "./classes";

/** Discord's window in the colors of these plugins. With `art` that plugin's drawing is at the top of it */
export const Window = ({ art, children, ...props }: ComponentProps<typeof Modal> & { art?: string; }) => (
    <Modal {...props}>
        <div className={cl("window")}>
            {art && <Art of={art} className={cl("banner")} />}
            {children}
        </div>
    </Modal>
);
