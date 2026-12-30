/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./look.css";

import { Modal } from "@webpack/common";
import type { ComponentProps } from "react";

import { cl } from "./classes";

/** Discord's window */
export const Window = ({ children, ...props }: ComponentProps<typeof Modal>) => (
    <Modal {...props}>
        <div className={cl("window")}>
            {children}
        </div>
    </Modal>
);
