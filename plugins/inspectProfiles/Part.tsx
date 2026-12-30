/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { TextInput } from "@webpack/common";
import type { ReactNode } from "react";

import { TextButton } from "../_shared/native";
import { Section } from "../_shared/ui";
import { Edit } from "./profile";
import { Look } from "./store";

/** One thing about a profile, with a way back to the real one while it is changed */
export function Part({ title, of, look, set, action, children }: Edit & { title: string; of: (keyof Look)[]; action?: ReactNode; children?: ReactNode; }) {
    const changed = of.some(key => look[key] !== undefined);

    return (
        <Section
            title={title}
            action={(action || changed) && (
                <>
                    {action}
                    {changed && <TextButton text="Use Real" onClick={() => set(Object.fromEntries(of.map(key => [key, undefined])))} />}
                </>
            )}
        >
            {children}
        </Section>
    );
}

/** A line of text on a profile. It is a change once it says something else than the real one */
export const TextPart = ({ title, field, real, ...edit }: Edit & { title: string; field: "globalName" | "username" | "pronouns"; real?: string | null; }) => (
    <Part title={title} of={[field]} {...edit}>
        <TextInput
            aria-label={title}
            fullWidth
            value={edit.look[field] ?? real ?? ""}
            onChange={(text: string) => edit.set({ [field]: text === (real ?? "") ? undefined : text })}
        />
    </Part>
);
