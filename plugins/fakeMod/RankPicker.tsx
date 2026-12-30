/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { GavelIcon, ShieldIcon, StarIcon } from "../_shared/icons";
import { Choice, Choices } from "../_shared/pick";
import { Section } from "../_shared/ui";
import { settings } from "./settings";
import { Rank, RANK_NAME, RANKS } from "./powers";

const ICONS = { trial: ShieldIcon, moderator: GavelIcon, senior: StarIcon };
const TONES = { trial: "info", moderator: "good", senior: "wait" } as const;

const ITEMS: Choice<Rank>[] = RANKS.map(id => ({ id, label: RANK_NAME[id], icon: ICONS[id], tone: TONES[id] }));

export function RankPicker() {
    const { rank } = settings.use(["rank"]);

    return (
        <Section title="Rank">
            <Choices label="Rank" items={ITEMS} picked={rank} onPick={next => void (settings.store.rank = next)} />
        </Section>
    );
}
