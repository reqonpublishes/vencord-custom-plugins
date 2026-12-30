/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./ctrlGate.css";

import { IconProps } from "@utils/types";
import { useLayoutEffect, useRef } from "@webpack/common";
import type { ReactNode, Ref } from "react";

/** On a button that only shows while Ctrl is held, and on the page while it is */
const GATED = "vc-cp-ctrl-only";
const DOWN = "vc-cp-ctrl-down";

export type GatedIcon = (props: IconProps & { innerRef?: Ref<SVGSVGElement>; } & Record<string, any>) => ReactNode;

const setDown = (down: boolean) => document.body.classList.toggle(DOWN, down);

const onKeyDown = (event: KeyboardEvent) => void (event.key === "Control" && !event.repeat && setDown(true));
const onKeyUp = (event: KeyboardEvent) => void (event.key === "Control" && setDown(false));
// letting go of Ctrl in another window is never heard here
const onBlur = () => void setDown(false);

/** The plugins with such a button that are on right now */
const wanting = new Set<string>();

export function startCtrlTracking(plugin: string) {
    if (!wanting.size) {
        window.addEventListener("keydown", onKeyDown);
        window.addEventListener("keyup", onKeyUp);
        window.addEventListener("blur", onBlur);
    }
    wanting.add(plugin);
}

export function stopCtrlTracking(plugin: string) {
    if (!wanting.delete(plugin) || wanting.size) return;

    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onBlur);
    setDown(false);
}

/**
 * Wrap a toolbar icon so the whole button it is on only shows while Ctrl is held.
 *
 * The button is marked once, before it is first drawn, and everything after that is a single class
 * on the page. So pressing Ctrl draws nothing again and looks for nothing.
 */
export function ctrlGated(Icon: GatedIcon): GatedIcon {
    return function CtrlGatedIcon(props) {
        const ref = useRef<SVGSVGElement>(null);

        useLayoutEffect(() => {
            const button = ref.current?.closest<HTMLElement>("button, [role='button'], [class*='button']");
            if (!button) return;

            button.classList.add(GATED);
            return () => button.classList.remove(GATED);
        }, []);

        return <Icon {...props} innerRef={ref} />;
    };
}
