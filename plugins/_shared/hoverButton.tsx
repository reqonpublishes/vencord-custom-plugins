/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./hoverButton.css";

import { Message } from "@vencord/discord-types";
import { ChannelStore, useLayoutEffect, useRef } from "@webpack/common";

import { choices, type When } from "./choices";
import { IconComponent } from "./icons";
import { hidesButtons } from "./share";

/**
 * The button a plugin has in the bar above a message. It is there always, only while Ctrl is held, or
 * never: that is chosen on Reqord Settings for all of them, or in each plugin without that.
 */

/** On a button that only shows while Ctrl is held, and on the page while it is */
const GATED = "vc-cp-ctrl-only";
const DOWN = "vc-cp-ctrl-down";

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

const gated = new Map<IconComponent, IconComponent>();

/**
 * An icon that makes the whole button it is on show only while Ctrl is held.
 *
 * The button is marked once, before it is first drawn, and everything after that is a single class
 * on the page. So pressing Ctrl draws nothing again and looks for nothing.
 */
function withCtrl(Icon: IconComponent): IconComponent {
    const known = gated.get(Icon);
    if (known) return known;

    function CtrlIcon(props: any) {
        const ref = useRef<SVGSVGElement>(null);

        useLayoutEffect(() => {
            const button = ref.current?.closest<HTMLElement>("button, [role='button'], [class*='button']");
            if (!button) return;

            button.classList.add(GATED);
            return () => button.classList.remove(GATED);
        }, []);

        return <Icon {...props} innerRef={ref} />;
    }
    gated.set(Icon, CtrlIcon);
    return CtrlIcon;
}

/** A plugin's own choice. There were others before, and what they were is closest to Ctrl */
export const ownChoice = (button: unknown): When => button === "always" || button === "never" ? button : "ctrl";

interface Button {
    label: string;
    icon: IconComponent;
    onClick(): void;
}

/** One for a plugin with hoverSettings. `on` says what it is on a message, and `icon` is it in Vencord's settings */
export const hoverButton = (settings: { store: any; }, icon: IconComponent, on: (message: Message) => Button) => ({
    icon,
    render(message: Message) {
        const when = choices.hover ?? ownChoice(settings.store.button);
        if (when === "never") return null;

        const { label, icon, onClick } = on(message);
        return {
            label,
            icon: when === "ctrl" || hidesButtons() ? withCtrl(icon) : icon,
            message,
            channel: ChannelStore.getChannel(message.channel_id),
            onClick
        };
    }
});
