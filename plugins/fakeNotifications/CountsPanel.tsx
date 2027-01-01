/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { classNameFactory } from "@api/Styles";
import { useState } from "@webpack/common";

import { mostOf, realCount, setShown, shiftFor, shownFor, Which } from ".";
import { ChatIcon, IconComponent, MailIcon, PersonIcon } from "../_shared/icons";
import { TextButton } from "../_shared/native";

const cl = classNameFactory("vc-cfn-");

/** One badge where Discord has it, and the number on it. An empty field is the real one, which is what stands in it then */
function Badge({ which, label, shownAs, icon: Icon }: { which: Which; label: string; shownAs: string; icon: IconComponent; }) {
    const real = realCount(which);
    const shift = shiftFor(which);
    const shows = shownFor(which, real);
    const [typed, setTyped] = useState(shift === null ? "" : String(shows));

    const set = (text: string) => {
        const digits = text.replace(/\D/g, "").slice(0, 7);
        const number = digits && String(Math.min(Number(digits), mostOf(which)));
        setTyped(number);
        setShown(which, number ? Number(number) : null);
    };
    const step = (by: number) => set(String(Math.max(0, shows + by)));

    return (
        <div className={cl("badge")} role="group" aria-label={label}>
            <div className={cl("row")}>
                <Icon size="md" />
                <span>{shownAs}</span>
                {!!shows && <span key={shows} className={cl("number")}>{shows.toLocaleString()}</span>}
            </div>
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

/** The left of Discord, with the numbers to change right on it */
export const CountsPanel = () => (
    <div className={cl("app")}>
        <div className={cl("bar")} aria-hidden>
            <span className={cl("home")}><ChatIcon size="md" /></span>
            <i /><i /><i />
        </div>
        <div className={cl("list")}>
            <Badge which="friends" label="Friend requests" shownAs="Friends" icon={PersonIcon} />
            <Badge which="requests" label="Message requests" shownAs="Message Requests" icon={MailIcon} />
            {[0, 1, 2].map(i => <div key={i} className={cl("ghost")} aria-hidden><i /><b /></div>)}
        </div>
    </div>
);
