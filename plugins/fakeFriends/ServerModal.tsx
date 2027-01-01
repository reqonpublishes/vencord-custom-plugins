/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { classNameFactory } from "@api/Styles";
import { LazyComponent } from "@utils/react";
import { RenderModalProps } from "@vencord/discord-types";
import { GuildMemberStore, GuildRoleStore, GuildStore, IconUtils, openModal, React, useEffect, useRef, UserStore, useState, useStateFromStores } from "@webpack/common";

import { TimeField } from "../_shared/form";
import { SearchIcon, ServerIcon } from "../_shared/icons";
import { Button, Checkbox, TextInput } from "../_shared/native";
import { myId, personOf } from "../_shared/people";
import { Face, Hint, Section } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { Window } from "../_shared/Window";
import { plural } from "../_shared/words";
import { memberList } from "./memberList";
import { changeSince, fakeAll, fakeOf, sinceOf, timesBetween, wouldShow } from "./store";

const cl = classNameFactory("vc-cff-");

const WEEK = 7 * 24 * 60 * 60_000;

/** How many of them are drawn at first, and each time you get near the last one */
const PAGE = 100;

const iconOf = ({ id, icon }: { id: string; icon?: string | null; }) => icon ? IconUtils.getGuildIconURL({ id, icon, size: 64 }) : null;

interface Member {
    id: string;
    name: string;
    tag: string;
    image: string | null;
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
            const { name, tag, image } = personOf(userId);
            return { id: userId, name, tag, image, search: [name, tag, nick, ...own.map(id => roles[id]?.name)].filter(Boolean).join("\n").toLowerCase() };
        });
}

/** Any `n` of these */
function someOf<T>(all: T[], n: number): T[] {
    const left = [...all];
    return Array.from({ length: Math.min(n, left.length) }, () => left.splice(Math.floor(Math.random() * left.length), 1)[0]);
}

/** Those there were stay where they are, and new ones come after them in any order, not in that of the alphabet */
function mixed(before: Member[], now: Member[]): Member[] {
    const fresh = new Map(now.map(member => [member.id, member]));
    const stay = before.flatMap(({ id }) => {
        const member = fresh.get(id);
        fresh.delete(id);
        return member ?? [];
    });
    return [...stay, ...someOf([...fresh.values()], fresh.size)];
}

const Search = ({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange(text: string): void; }) =>
    <TextInput leading={SearchIcon} clearable fullWidth autoFocus placeholder={placeholder} aria-label={label} value={value} onChange={onChange} />;

/** Somebody to pick. Drawn again only when something about them changed, as there can be thousands */
const Person = LazyComponent(() => React.memo(({ id, name, tag, image, on, onPress }: Member & { on: boolean; onPress(id: string, shift: boolean): void; }) => (
    <button type="button" role="checkbox" aria-checked={on} aria-label={name} className={cl("person", on ? "person-on" : "")} onClick={event => onPress(id, event.shiftKey)}>
        {image ? <img className={cl("person-face")} src={image} alt="" loading="lazy" /> : <Face name={name} />}
        <span className={cl("who")}>
            <span className={cl("person-name")}>{name}</span>
            <span className={cl("person-tag")}>{tag}</span>
        </span>
        <span className={cl("check")} aria-hidden><Checkbox checked={on} displayOnly /></span>
    </button>
)));

function People({ guildId, picked, onPick }: { guildId: string; picked: ReadonlySet<string>; onPick(ids: Set<string>): void; }) {
    const count = useStateFromStores([GuildMemberStore], () => GuildMemberStore.getMemberIds(guildId).length, [guildId]);
    const [query, setQuery] = useState("");
    const [amount, setAmount] = useState("50");
    const [drawn, setDrawn] = useState(PAGE);

    // Worked out again only when somebody new is there
    const [known, setKnown] = useState({ count: -1, members: [] as Member[] });
    if (known.count !== count) setKnown({ count, members: mixed(known.members, membersOf(guildId)) });

    // More of them as you scroll, as in the member list next to a chat
    const [list] = useState(() => memberList(guildId));
    const [loading, setLoading] = useState(false);
    useEffect(() => list.close, []);

    const words = query.trim().toLowerCase();
    const found = words ? known.members.filter(({ search }) => search.includes(words)) : known.members;
    const allPicked = !!found.length && found.every(({ id }) => picked.has(id));

    const loadMore = async () => {
        if (loading || !list.hasMore()) return;
        setLoading(true);
        await list.more();
        setLoading(false);
    };
    useEffect(() => void loadMore(), []);

    const onScroll = ({ currentTarget: box }: React.UIEvent<HTMLElement>) => {
        if (box.scrollHeight - box.scrollTop - box.clientHeight > 600) return;
        if (drawn < found.length) setDrawn(drawn + PAGE);
        else void loadMore();
    };

    const toggle = (ids: string[], on: boolean) => {
        const next = new Set(picked);
        for (const id of ids) on ? next.add(id) : next.delete(id);
        onPick(next);
    };

    /** The one pressed last. Shift goes from there to this one */
    const last = useRef<string | null>(null);
    const press = (id: string, shift: boolean) => {
        const [from, to] = [last.current, id].map(one => found.findIndex(member => member.id === one)).sort((a, b) => a - b);
        const ids = shift && from !== -1 ? found.slice(from, to + 1).map(one => one.id) : [id];
        toggle(ids, !picked.has(id));
        last.current = id;
    };
    // The same function every time, so nobody is drawn again because of it
    const now = useRef(press);
    now.current = press;
    const [onPress] = useState(() => (id: string, shift: boolean) => now.current(id, shift));

    return (
        <Section>
            <div className={cl("tools")}>
                <Search label="Search members" placeholder="Search by name or role" value={query} onChange={text => { setQuery(text); setDrawn(PAGE); }} />
                <input className={cl("amount")} aria-label="How many" inputMode="numeric" value={amount} onChange={event => setAmount(event.currentTarget.value.replace(/\D/g, "").slice(0, 5))} />
                <Button size="md" text="Select at Random" disabled={!Number(amount) || !found.length} onClick={() => onPick(new Set(someOf(found, Number(amount)).map(({ id }) => id)))} />
                <Button size="md" text={`${allPicked ? "Unselect" : "Select"} All ${found.length}`} disabled={!found.length} onClick={() => toggle(found.map(({ id }) => id), !allPicked)} />
            </div>
            <div className={cl("people")} role="group" aria-label="Members" onScroll={onScroll}>
                {found.slice(0, drawn).map(member => <Person key={member.id} {...member} on={picked.has(member.id)} onPress={onPress} />)}
                <div className={cl("end")}>
                    {drawn < found.length ? null : loading ? "Loading…" : list.hasMore() ? <Button text="Load More" onClick={loadMore} /> : !found.length && "No results"}
                </div>
            </div>
            <Hint>Scroll down to load more people. Hold Shift to select everyone in between.</Hint>
        </Section>
    );
}

/** Your servers, to pick one */
function Servers({ onPick }: { onPick(id: string): void; }) {
    const [query, setQuery] = useState("");
    const words = query.trim().toLowerCase();
    const found = Object.values(GuildStore.getGuilds())
        .filter(({ name }) => name.toLowerCase().includes(words))
        .sort((a, b) => a.name.localeCompare(b.name));

    return (
        <Section>
            <Search label="Search servers" placeholder="Search servers" value={query} onChange={setQuery} />
            <div className={cl("people")} role="group" aria-label="Servers">
                {found.map(guild => (
                    <button key={guild.id} type="button" className={cl("person")} onClick={() => onPick(guild.id)}>
                        <Face name={guild.name} image={iconOf(guild)} icon={ServerIcon} square />
                        <span className={cl("who")}><span className={cl("person-name")}>{guild.name}</span></span>
                    </button>
                ))}
                {!found.length && <div className={cl("end")}>No results</div>}
            </div>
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
    const pickServer = (id: string) => {
        setGuildId(id);
        setPicked(new Set());
    };

    const guild = GuildStore.getGuild(guildId);

    return (
        <Window
            {...rootProps}
            size="xl"
            title="Fake Friend Requests"
            subtitle={guild ? undefined : "Pick a server"}
            actions={[
                { text: picked.size ? `Add ${plural(picked.size, "Request")}` : "Add Requests", variant: "primary", disabled: !picked.size, onClick: add },
                { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
            ]}
        >
            {guild ? (
                <>
                    <div className={cl("server")}>
                        <Face name={guild.name} image={iconOf(guild)} icon={ServerIcon} square />
                        <span className={cl("who")}><span className={cl("person-name")}>{guild.name}</span></span>
                        <Button text="Change Server" onClick={() => pickServer("")} />
                    </div>
                    <People key={guildId} guildId={guildId} picked={picked} onPick={setPicked} />
                    <div className={cl("dates")}>
                        <TimeField label="First request" value={first} to={["A Week Ago", now - WEEK]} onChange={setFirst} />
                        <TimeField label="Last request" value={last} to={["Now", now]} onChange={setLast} />
                    </div>
                    <Hint>Each one gets a random time in between</Hint>
                </>
            ) : <Servers onPick={pickServer} />}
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
