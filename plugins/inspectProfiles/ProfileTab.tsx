/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { moment, SearchableSelect, TextArea, TextInput, useState } from "@webpack/common";

import { DateField } from "../_shared/DateField";
import { BoltIcon, CloseIcon, ProfileIcon } from "../_shared/icons";
import { Button, Chips, IconButton } from "../_shared/native";
import { Line, Row, Rows } from "../_shared/ui";
import { plural } from "../_shared/words";
import { Part, TextPart } from "./Part";
import { realActivities } from "./presence";
import { cl, customStatusOf, Edit, realOf, statusOf } from "./profile";
import { serviceOf, services } from "./services";
import { Connection, CustomStatus, Look, NOTHING } from "./store";

const dot = (status: string) => () => <span className={cl("dot", `dot-${status}`)} />;

/** The four dots, in the order of Discord's own status menu */
const STATUSES = [
    { id: "online" as const, label: "Online", icon: dot("online") },
    { id: "idle" as const, label: "Idle", icon: dot("idle") },
    { id: "dnd" as const, label: "Do Not Disturb", icon: dot("dnd") },
    { id: "invisible" as const, label: "Invisible", icon: dot("invisible") }
];

const DOING = ["Playing", "Streaming", "Listening to", "Watching", "", "Competing in"];

const without = <T,>(list: T[], at: number) => list.filter((_, i) => i !== at);

function CustomStatusPart(edit: Edit) {
    const now = customStatusOf(edit.userId, edit.look);
    const emoji = typeof now?.emoji === "string" ? now.emoji : now?.emoji?.id ? `:${now.emoji.name}:` : now?.emoji?.name;

    const change = (part: CustomStatus) => {
        const next = { text: now?.text ?? "", emoji: now?.emoji, ...part };
        edit.set({ customStatus: next.text || next.emoji ? next : NOTHING });
    };

    return (
        <Part title="Custom status" of={["customStatus"]} {...edit}>
            <Line>
                <div className={cl("emoji")}>
                    <TextInput aria-label="Emoji" placeholder="🙂" fullWidth value={emoji ?? ""} onChange={(text: string) => change({ emoji: text.trim() || undefined })} />
                </div>
                <div className={cl("grow")}>
                    <TextInput aria-label="Custom status" fullWidth value={now?.text ?? ""} onChange={(text: string) => change({ text })} />
                </div>
            </Line>
        </Part>
    );
}

/** What they are doing and what they did lately. Copied from somebody rather than typed, so it can only be taken off */
function ActivityParts(edit: Edit) {
    const { userId, look, set } = edit;
    const activities: any[] = look.activities ?? realActivities(userId).filter(({ type }) => type !== 4);
    const { recentActivity, widgets } = look;

    return (
        <>
            {(!!activities.length || look.activities) && (
                <Part title="Activity" of={["activities"]} {...edit}>
                    <Rows>
                        {activities.map(({ type, name, details, state }, i) => (
                            <Row key={name + i} icon={BoltIcon} square name={[DOING[type], name].filter(Boolean).join(" ")} detail={[details, state].filter(Boolean).join(" · ")}>
                                <IconButton icon={CloseIcon} label="Remove" onClick={() => set({ activities: without(activities, i) })} />
                            </Row>
                        ))}
                    </Rows>
                </Part>
            )}
            {recentActivity && (
                <Part title="Recent activity" of={["recentActivity"]} {...edit}>
                    <Rows>
                        {recentActivity.map(({ extra, ended_at }, i) => (
                            <Row key={i} icon={BoltIcon} square name={extra?.game_name ?? extra?.title ?? "Activity"} detail={ended_at && moment(ended_at).fromNow()}>
                                <IconButton icon={CloseIcon} label="Remove" onClick={() => set({ recentActivity: without(recentActivity, i) })} />
                            </Row>
                        ))}
                    </Rows>
                </Part>
            )}
            {widgets && (
                <Part title="Board" of={["widgets"]} {...edit}>
                    {!!widgets.length && (
                        <Row icon={ProfileIcon} square name={plural(widgets.length, "widget")}>
                            <IconButton icon={CloseIcon} label="Remove" onClick={() => set({ widgets: [] })} />
                        </Row>
                    )}
                </Part>
            )}
        </>
    );
}

function ConnectionsPart(edit: Edit) {
    const { userId, look, set } = edit;
    const connections: Connection[] = look.connections ?? realOf(userId).profile?.connectedAccounts ?? [];
    const [type, setType] = useState("spotify");
    const [typed, setTyped] = useState("");
    const name = typed.trim();
    const all = services();

    const add = () => {
        if (!name) return;
        set({ connections: [...connections, { type, id: name, name, verified: true }] });
        setTyped("");
    };

    return (
        <Part title="Connections" of={["connections"]} {...edit}>
            <Line>
                <div className={cl("service")}>
                    <SearchableSelect
                        options={all}
                        value={all.find(({ value }) => value === type)}
                        onChange={(picked: any) => setType(picked?.value ?? picked)}
                        closeOnSelect
                    />
                </div>
                <div className={cl("grow")}>
                    <TextInput aria-label="Account name" placeholder="Account name" fullWidth value={typed} onChange={setTyped} onKeyDown={(event: any) => event.key === "Enter" && add()} />
                </div>
                <Button text="Add" size="md" disabled={!name} onClick={add} />
            </Line>
            {!!connections.length && (
                <Rows>
                    {connections.map((one, i) => {
                        const service = serviceOf(one.type);
                        return (
                            <Row key={one.type + one.id + i} image={service.logo} square name={one.name} detail={service.name}>
                                <IconButton icon={CloseIcon} label="Remove" onClick={() => set({ connections: without(connections, i) })} />
                            </Row>
                        );
                    })}
                </Rows>
            )}
        </Part>
    );
}

export function ProfileTab(edit: Edit) {
    const { userId, look, set } = edit;
    const { user, profile, since, name } = realOf(userId);
    const bio = profile?.bio ?? "";

    return (
        <>
            <div className={cl("pair")}>
                <TextPart title="Display name" field="globalName" real={name} {...edit} />
                <TextPart title="Username" field="username" real={user?.username} {...edit} />
            </div>
            <TextPart title="Pronouns" field="pronouns" real={profile?.pronouns} {...edit} />
            <Part title="About me" of={["bio"]} {...edit}>
                <TextArea aria-label="About me" rows={3} autosize value={look.bio ?? bio} onChange={(text: string) => set({ bio: text === bio ? undefined : text })} />
            </Part>
            <Part title="Member since" of={["memberSince"]} {...edit}>
                <DateField value={look.memberSince ?? since} upTo={Date.now()} onChange={memberSince => set({ memberSince })} />
            </Part>
            <Part title="Status" of={["status"]} {...edit}>
                <Chips<NonNullable<Look["status"]>> label="Status" items={STATUSES} picked={statusOf(userId, look)} onPick={status => set({ status })} />
            </Part>
            <CustomStatusPart {...edit} />
            <ActivityParts {...edit} />
            <ConnectionsPart {...edit} />
        </>
    );
}
