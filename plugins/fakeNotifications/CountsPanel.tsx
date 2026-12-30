/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { classNameFactory } from "@api/Styles";
import { useState } from "@webpack/common";

import { realCount, setShown, shiftFor, Which } from ".";
import { IconComponent, MailIcon, PersonAddIcon } from "../_shared/icons";
import { TextButton } from "../_shared/native";

const cl = classNameFactory("vc-cfn-");

const MOST = 9_999_999;

/** One badge as it is going to look, and the number on it. An empty field is the real one, which is what stands in it then */
function Badge({ which, label, icon: Icon }: { which: Which; label: string; icon: IconComponent; }) {
    const real = realCount(which);
    const shift = shiftFor(which);
    const shows = Math.max(0, real + (shift ?? 0));
    const [typed, setTyped] = useState(shift === null ? "" : String(shows));

    const set = (text: string) => {
        const number = text.replace(/\D/g, "").slice(0, 7);
        setTyped(number);
        setShown(which, number ? Math.min(Number(number), MOST) : null);
    };
    const step = (by: number) => set(String(Math.max(0, shows + by)));

    return (
        <div className={cl("badge")}>
            <div className={cl("icon")}>
                <Icon width={44} height={44} />
                {!!shows && <span className={cl("number")}>{shows.toLocaleString()}</span>}
            </div>
            <div className={cl("name")}>{label}</div>
            <div className={cl("stepper")}>
                <button type="button" aria-label={`Lower ${label}`} disabled={!shows} onClick={() => step(-1)}>−</button>
                <input aria-label={label} inputMode="numeric" placeholder={String(real)} value={typed} onChange={event => set(event.currentTarget.value)} />
                <button type="button" aria-label={`Raise ${label}`} onClick={() => step(1)}>+</button>
            </div>
            <div className={cl("real")}>
                {shift === null ? "Real number" : <TextButton text={`Reset to ${real}`} onClick={() => set("")} />}
            </div>
        </div>
    );
}

export const CountsPanel = () => (
    <div className={cl("badges")}>
        <Badge which="friends" label="Friend requests" icon={PersonAddIcon} />
        <Badge which="requests" label="Message requests" icon={MailIcon} />
    </div>
);
