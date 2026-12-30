/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { TextInput, useState } from "@webpack/common";

import { realCount, setShown, shiftFor, Which } from ".";
import { Field } from "../_shared/native";

const MOST = 9_999_999;

/** The number one badge shows. An empty field is the real one, which is what stands in it then */
function Badge({ which, label }: { which: Which; label: string; }) {
    const real = realCount(which);
    const shift = shiftFor(which);
    const [typed, setTyped] = useState(shift === null ? "" : String(Math.max(0, real + shift)));

    const set = (text: string) => {
        const number = text.replace(/\D/g, "");
        setTyped(number);
        setShown(which, number ? Math.min(Number(number), MOST) : null);
    };

    return (
        <Field label={label} description={`Really ${real}`} layout="horizontal">
            {({ controlId }) => <div style={{ width: 120 }}><TextInput id={controlId} aria-label={label} inputMode="numeric" clearable placeholder={String(real)} value={typed} onChange={set} /></div>}
        </Field>
    );
}

export const CountsPanel = () => (
    <>
        <Badge which="friends" label="Friend requests" />
        <Badge which="requests" label="Message requests" />
    </>
);
