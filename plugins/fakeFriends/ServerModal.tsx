/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { classNameFactory } from "@api/Styles";
import { RenderModalProps } from "@vencord/discord-types";
import { GuildMemberStore, GuildRoleStore, GuildStore, IconUtils, openModal, UserStore, useState, useStateFromStores } from "@webpack/common";

import { TimeField } from "../_shared/form";
import { SearchIcon, ServerIcon } from "../_shared/icons";
import { Button, Checkbox, TextButton, TextInput } from "../_shared/native";
import { myId, personOf } from "../_shared/people";
import { FaceItem, SearchFaces } from "../_shared/pick";
import { Face, Hint, Section } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { Window } from "../_shared/Window";
import { plural } from "../_shared/words";
import { changeSince, fakeAll, fakeOf, sinceOf, timesBetween, wouldShow } from "./store";

const cl = classNameFactory("vc-cff-");

const WEEK = 7 * 24 * 60 * 60_000;

/** How many of them are drawn at first, and with each press on Show more */
const PAGE = 50;

const findServers = (words: string): FaceItem[] => Object.values(GuildStore.getGuilds())
    .filter(({ name }) => name.toLowerCase().includes(words))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ id, name, icon }) => ({ id, label: name, image: icon && IconUtils.getGuildIconURL({ id, icon, size: 64 }), icon: ServerIcon, square: true }));

interface Member {
    id: string;
    name: string;
    tag: string;
    /** What a search looks in: names and roles */
    search: string;
}

/** Everybody in a server that Discord has loaded and that a fake request would show for */
function membersOf(guildId: string): Member[] {
    const roles = GuildRoleStore.getRolesSnapshot(guildId) ?? {};

    return GuildMemberStore.getMembers(guildId)
        .filter(({ userId }) => {
            const user = UserStore.getUser(userId);
            return user && !user.bot && userId !== myId() && !fakeOf(userId) && wouldShow(userId, "incoming");
        })
        .map(({ userId, nick, roles: own }) => {
            const { name, tag } = personOf(userId);
            return { id: userId, name, tag, search: [name, tag, nick, ...own.map(id => roles[id]?.name)].filter(Boolean).join("\n").toLowerCase() };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
}

/** Any `n` of these */
function someOf<T>(all: T[], n: number): T[] {
    const left = [...all];
    return Array.from({ length: Math.min(n, left.length) }, () => left.splice(Math.floor(Math.random() * left.length), 1)[0]);
}

function People({ guildId, picked, onPick }: { guildId: string; picked: ReadonlySet<string>; onPick(ids: Set<string>): void; }) {
    const count = useStateFromStores([GuildMemberStore], () => GuildMemberStore.getMemberIds(guildId).length, [guildId]);
    const [query, setQuery] = useState("");
    const [amount, setAmount] = useState("50");
    const [drawn, setDrawn] = useState(PAGE);

    // Worked out again only when somebody new is there, as a server can have thousands
    const [known, setKnown] = useState({ count: -1, members: [] as Member[] });
    if (known.count !== count) setKnown({ count, members: membersOf(guildId) });

    const words = query.trim().toLowerCase();
    const found = known.members.filter(({ search }) => search.includes(words));
    const allPicked = !!found.length && found.every(({ id }) => picked.has(id));

    const toggle = (ids: string[], on: boolean) => {
        const next = new Set(picked);
        for (const id of ids) on ? next.add(id) : next.delete(id);
        onPick(next);
    };

    return (
        <Section
            title="Who"
            action={!!found.length && <TextButton text={`${allPicked ? "Unselect" : "Select"} All ${found.length}`} onClick={() => toggle(found.map(({ id }) => id), !allPicked)} />}
        >
            <TextInput
                leading={SearchIcon}
                clearable
                fullWidth
                placeholder="Search by name or role"
                aria-label="Search members"
                value={query}
                onChange={(text: string) => { setQuery(text); setDrawn(PAGE); }}
            />
            <div className={cl("people")} role="group" aria-label="Members">
                {!found.length && <Hint>{words ? "No results" : "No members loaded"}</Hint>}
                {found.slice(0, drawn).map(({ id, name, tag }) => (
                    <button
                        key={id}
                        type="button"
                        role="checkbox"
                        aria-checked={picked.has(id)}
                        aria-label={name}
                        className={cl("person")}
                        onClick={() => toggle([id], !picked.has(id))}
                    >
                        <Face name={name} image={personOf(id).image} />
                        <span className={cl("who")}>
                            <span className={cl("person-name")}>{name}</span>
                            <span className={cl("person-tag")}>{tag}</span>
                        </span>
                        <span aria-hidden><Checkbox checked={picked.has(id)} displayOnly /></span>
                    </button>
                ))}
                {found.length > drawn && <TextButton text="Show more" onClick={() => setDrawn(drawn + PAGE)} />}
            </div>
            <div className={cl("random")}>
                <input aria-label="How many" inputMode="numeric" value={amount} onChange={event => setAmount(event.currentTarget.value.replace(/\D/g, "").slice(0, 5))} />
                <Button text="Select at Random" disabled={!Number(amount) || !found.length} onClick={() => onPick(new Set(someOf(found, Number(amount)).map(({ id }) => id)))} />
            </div>
            <Hint>Someone missing? Scroll the server's member list, then open this again.</Hint>
        </Section>
    );
}

/** Fake requests from many people in a server at once */
function ServerModal({ rootProps, from }: { rootProps: RenderModalProps; from?: string; }) {
    const [now] = useState(() => Date.now());
    const [guildId, setGuildId] = useState(from ?? "");
    const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
    const [first, setFirst] = useState(now - WEEK);
    const [last, setLast] = useState(now);

    const add = () => {
        const ids = [...picked];
        remember("Add Fake Friend Requests", fakeAll(ids, "incoming", timesBetween(ids, first, last), guildId));
        rootProps.onClose();
    };

    return (
        <Window
            {...rootProps}
            size="lg"
            title="Fake Friend Requests"
            subtitle={GuildStore.getGuild(guildId)?.name ?? "Pick a server"}
            actions={[
                { text: picked.size ? `Add ${plural(picked.size, "Request")}` : "Add Requests", variant: "primary", disabled: !picked.size, onClick: add },
                { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
            ]}
        >
            {!from && (
                <Section title="Server">
                    <SearchFaces label="Server" find={findServers} onPick={id => { setGuildId(id); setPicked(new Set()); }} />
                </Section>
            )}
            {!!guildId && (
                <>
                    <People key={guildId} guildId={guildId} picked={picked} onPick={setPicked} />
                    <TimeField label="First request" value={first} to={["A Week Ago", now - WEEK]} onChange={setFirst} />
                    <TimeField label="Last request" value={last} to={["Now", now]} onChange={setLast}>
                        <Hint>Each one gets a random time in between</Hint>
                    </TimeField>
                </>
            )}
        </Window>
    );
}

export const openFakeRequests = (guildId?: string) => openModal(rootProps => <ServerModal rootProps={rootProps} from={guildId} />);

/** When somebody faked sent or got their request, or became a friend */
function DateModal({ rootProps, id }: { rootProps: RenderModalProps; id: string; }) {
    const [now] = useState(() => Date.now());
    const [at, setAt] = useState(sinceOf(id));

    const apply = () => {
        remember("Change Fake Date", changeSince(id, at));
        rootProps.onClose();
    };

    return (
        <Window
            {...rootProps}
            title="Change Date"
            subtitle={personOf(id).name}
            actions={[
                { text: "Apply", variant: "primary", onClick: apply },
                { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
            ]}
        >
            <TimeField label={fakeOf(id) === "friended" ? "Friends since" : "Request sent"} value={at} to={["Now", now]} onChange={setAt} />
        </Window>
    );
}

export const openDate = (id: string) => openModal(rootProps => <DateModal rootProps={rootProps} id={id} />);
