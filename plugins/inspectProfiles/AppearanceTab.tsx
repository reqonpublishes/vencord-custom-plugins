/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ColorPicker, TextInput } from "@webpack/common";

import { Button, Chips, TextButton } from "../_shared/native";
import { Line } from "../_shared/ui";
import { Part } from "./Part";
import { isLink, usePicture } from "./picture";
import { cl, Edit, realOf } from "./profile";
import { NOTHING } from "./store";

const NITRO = [
    { id: "0", label: "None" },
    { id: "1", label: "Classic" },
    { id: "3", label: "Basic" },
    { id: "2", label: "Nitro" }
];

function PicturePart({ title, field, ...edit }: Edit & { title: string; field: "avatar" | "banner"; }) {
    const { look, set } = edit;
    const change = (picture?: string) => set({ [field]: picture });
    const { isBusy, pick } = usePicture(field, change);
    const now = look[field];

    return (
        <Part title={title} of={[field]} action={now !== NOTHING && <TextButton text="Remove" onClick={() => change(NOTHING)} />} {...edit}>
            <Line>
                <div className={cl("grow")}>
                    <TextInput
                        aria-label={`${title} link`}
                        placeholder={now && now !== NOTHING ? "Uploaded" : "Image link"}
                        fullWidth
                        value={isLink(now) ? now : ""}
                        // Only a link counts, so one is pasted rather than typed letter by letter
                        onChange={(text: string) => (isLink(text.trim()) || !text) && change(text.trim() || undefined)}
                    />
                </div>
                <Button text="Upload" size="md" loading={isBusy} onClick={pick} />
            </Line>
        </Part>
    );
}

export function AppearanceTab(edit: Edit) {
    const { userId, look, set } = edit;
    const { user, profile } = realOf(userId);
    const colours: number[] | undefined = look.themeColors ?? profile?.themeColors;

    const setColour = (at: number, colour: number | null) => set(({ themeColors = colours ?? [colour, colour] }) => {
        const [first, second] = themeColors as number[];
        return { themeColors: at ? [first, colour ?? 0] : [colour ?? 0, second] };
    });

    return (
        <>
            <PicturePart title="Avatar" field="avatar" {...edit} />
            <PicturePart title="Banner" field="banner" {...edit} />
            <Part title="Profile colors" of={["themeColors"]} {...edit}>
                <div className={cl("colours")}>
                    {["Primary", "Accent"].map((name, i) => (
                        <ColorPicker key={name} color={colours?.[i] ?? null} showEyeDropper label={<span className={cl("small")}>{name}</span>} onChange={colour => setColour(i, colour)} />
                    ))}
                </div>
            </Part>
            <Part title="Nitro" of={["premiumType"]} {...edit}>
                <Chips<string> label="Nitro" items={NITRO} picked={String(look.premiumType ?? profile?.premiumType ?? user?.premiumType ?? 0)} onPick={tier => set({ premiumType: Number(tier) })} />
            </Part>
        </>
    );
}
