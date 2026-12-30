/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./art.css";

import { IconUtils } from "@webpack/common";
import type { ReactNode } from "react";

import { cl } from "./classes";
import { BlockIcon, BookmarkIcon, ChatIcon, EyeOffIcon, FlagIcon, GavelIcon, IconComponent, MailIcon, PersonIcon, PhoneIcon, RefreshIcon, StarIcon } from "./icons";
import { myId, personOf } from "./people";

/**
 * A picture for each plugin, made of what it changes in Discord: a DM, a message, a badge. It is
 * plain Discord while the plugin is off, and shows what that does as soon as it is on. The people
 * in them are made up, with the pictures Discord gives to who has none, except for you.
 */

// ---------------------------------------------------------------- pieces of Discord

const NAMES = { maya: "Maya", leo: "Leo", noah: "Noah", ivy: "Ivy" };
type Who = keyof typeof NAMES | "you";

/** Accounts that are nobody's, each with another of Discord's own pictures */
const IDS: Record<string, string> = { maya: String(1n << 22n), leo: String(2n << 22n), noah: String(3n << 22n), ivy: String(4n << 22n) };

const nameOf = (who: Who) => who === "you" ? personOf(myId()!, "You").name : NAMES[who];
const imageOf = (who: Who) => who === "you" ? personOf(myId()!).image : IconUtils.getDefaultAvatarURL?.(IDS[who]);

const Avatar = ({ who, online, big }: { who: Who; online?: boolean; big?: boolean; }) => (
    <span className={cl("art-avatar", big ? "art-avatar-big" : "")}>
        <img src={imageOf(who) ?? undefined} alt="" />
        {online && <i />}
    </span>
);

/** What it says while the plugin is on, and while it is off */
const Now = ({ on, off }: { on?: ReactNode; off?: ReactNode; }) => <>{on && <span className={cl("if-on")}>{on}</span>}{off && <span className={cl("if-off")}>{off}</span>}</>;

/** Struck out once the plugin is on, whatever it is */
const Gone = ({ children, says = "Hidden" }: { children: ReactNode; says?: string; }) => (
    <div className={cl("art-gone")}>
        <div className={cl("art-gone-real")}>{children}</div>
        <div className={cl("art-gone-now")}><EyeOffIcon size="xs" />{says}</div>
    </div>
);

/** Only there once the plugin is on */
const New = ({ children }: { children: ReactNode; }) => <div className={cl("art-new")}><div>{children}</div></div>;

const Row = ({ who, detail, active, children }: { who: Who; detail?: ReactNode; active?: boolean; children?: ReactNode; }) => (
    <div className={cl("art-row", active ? "art-row-active" : "")}>
        <Avatar who={who} online />
        <div className={cl("art-text")}><b>{nameOf(who)}</b>{detail && <small>{detail}</small>}</div>
        {children}
    </div>
);

const Message = ({ who, time, children }: { who: Who; time: ReactNode; children: ReactNode; }) => (
    <div className={cl("art-message")}>
        <Avatar who={who} />
        <div className={cl("art-text")}><div><b>{nameOf(who)}</b><time>{time}</time></div><p>{children}</p></div>
    </div>
);

const Nav = ({ icon: Icon, name, badge }: { icon: IconComponent; name: string; badge: [on: string, off: string]; }) => (
    <div className={cl("art-row", "art-nav")}>
        <Icon size="sm" />
        <b>{name}</b>
        <Now on={<em>{badge[0]}</em>} off={badge[1] && <em>{badge[1]}</em>} />
    </div>
);

const Server = ({ children, back }: { children: string; back: string; }) => <span className={cl("art-server")} style={{ background: back }}>{children}</span>;

const Entry = ({ icon: Icon, name, danger }: { icon: IconComponent; name: string; danger?: boolean; }) =>
    <div className={cl("art-entry", danger ? "art-danger" : "")}>{name}<Icon size="xs" /></div>;

const List = ({ children }: { children: ReactNode; }) => <div className={cl("art-list")}>{children}</div>;
const Chat = ({ children }: { children: ReactNode; }) => <div className={cl("art-chat")}>{children}</div>;

const CallBar = ({ children }: { children: ReactNode; }) => (
    <div className={cl("art-box")}>
        <span className={cl("art-phone")}><PhoneIcon size="xs" /></span>
        <div className={cl("art-text")}>{children}</div>
    </div>
);

// ---------------------------------------------------------------- one for each plugin

const PICTURES: Record<string, () => ReactNode> = {
    InspectMessages: () => (
        <Chat>
            <Message who="leo" time="9:41 PM"><Now on={<><s>see you at 6</s>see you at 8</>} off="see you at 6" /></Message>
            <Message who="maya" time="9:42 PM">okay</Message>
        </Chat>
    ),

    InspectProfiles: () => (
        <div className={cl("art-profile")}>
            <div className={cl("art-banner")} />
            <div className={cl("art-face")}><Avatar who="you" big online /></div>
            <Now on={<div className={cl("art-badges")}><StarIcon size="xs" /><BookmarkIcon size="xs" /><FlagIcon size="xs" /></div>} />
            <b>{nameOf("you")}</b>
            <small><Now on="New name, picture and badges" off="Online" /></small>
        </div>
    ),

    HideMessages: () => (
        <Chat>
            <Message who="maya" time="9:40 PM">did you see it?</Message>
            <Gone><Message who="leo" time="9:41 PM">don't tell anyone</Message></Gone>
        </Chat>
    ),

    HideDMs: () => <List><Row who="maya" /><Gone><Row who="leo" /></Gone><Row who="noah" /></List>,

    HideFriends: () => (
        <List>
            <div className={cl("art-label")}>Online — <Now on="1" off="2" /></div>
            <Gone><Row who="noah" detail="Online" /></Gone>
            <Row who="ivy" detail="Online" />
        </List>
    ),

    HideServers: () => (
        <div className={cl("art-servers")}>
            <Server back="#3d7f63">GG</Server>
            <Gone says=""><Server back="#8a4b4b">MC</Server></Gone>
            <Server back="#4c6491">Art</Server>
            <Server back="#7a6440">24</Server>
        </div>
    ),

    HideCall: () => (
        <List>
            <Gone says="Call hidden"><div className={cl("art-calling")}><Avatar who="maya" big /><Avatar who="you" big /></div></Gone>
        </List>
    ),

    FakeMessages: () => (
        <Chat>
            <Message who="maya" time="9:41 PM">who won?</Message>
            <New><Message who="leo" time="9:42 PM">you did</Message></New>
        </Chat>
    ),

    FakeFriends: () => (
        <List>
            <div className={cl("art-label")}>All friends — <Now on="2" off="1" /></div>
            <New><Row who="noah" detail="Online" active><span className={cl("art-tag")}>Added</span></Row></New>
            <Row who="maya" detail="Online" />
        </List>
    ),

    FakeCalls: () => (
        <Chat>
            <Message who="maya" time="9:41 PM">call me</Message>
            <New><CallBar><b>Maya started a call</b><small>Lasted 2 hours</small></CallBar></New>
        </Chat>
    ),

    FakeTime: () => (
        <Chat>
            <Message who="maya" time={<Now on="Yesterday at 2:15 AM" off="Today at 9:41 PM" />}>are you up?</Message>
            <Message who="you" time={<Now on="Yesterday at 2:16 AM" off="Today at 9:42 PM" />}>yes</Message>
        </Chat>
    ),

    FakeNotifications: () => <List><Nav icon={PersonIcon} name="Friends" badge={["99", "1"]} /><Nav icon={MailIcon} name="Message Requests" badge={["7", ""]} /></List>,

    FakeMod: () => (
        <div className={cl("art-menu")}>
            <Entry icon={BlockIcon} name="Block" danger />
            <New><Entry icon={GavelIcon} name="Suspend Account" danger /><Entry icon={FlagIcon} name="Send for Review" /></New>
        </div>
    ),

    Bookmarks: () => (
        <List>
            <div className={cl("art-tabs")}><span>Online</span><span>All</span><Now on={<strong>Bookmarked</strong>} /></div>
            <Row who="ivy" detail="Online"><BookmarkIcon size="xs" className={cl("if-on")} /></Row>
        </List>
    ),

    QuietDMs: () => (
        <List>
            <Row who="noah" detail="Online"><span className={cl("art-round")}><ChatIcon size="xs" /></span></Row>
            <New><div className={cl("art-type")}>Message @Noah</div></New>
        </List>
    ),

    CallLength: () => (
        <div className={cl("art-box", "art-voice")}>
            <div className={cl("art-text")}><b>Voice Connected</b><small><Now on="1h 22m 26s · " />Maya</small></div>
            <PhoneIcon size="sm" />
        </div>
    ),

    QuickRestart: () => <div className={cl("art-keys")}><kbd>Ctrl</kbd>+<kbd>R</kbd></div>,

    Performance: () => (
        <Chat>
            <div className={cl("art-blocked")}>3 blocked messages</div>
            <New><Message who="maya" time="9:41 PM">older messages load</Message></New>
        </Chat>
    ),

    CloudSync: () => (
        <div className={cl("art-sync")}>
            <div className={cl("art-screen")}><Row who="maya" /><Row who="leo" /></div>
            <RefreshIcon size="md" />
            <div className={cl("art-screen", "art-mobile")}><Row who="maya" /><Row who="leo" /></div>
        </div>
    ),

    /** All of Discord, with something of each in it */
    All: () => (
        <div className={cl("art-app")}>
            <div className={cl("art-rail")}><Server back="#3d7f63">GG</Server><Server back="#4c6491">Art</Server><Server back="#7a6440">24</Server></div>
            <div className={cl("art-side")}><Row who="maya" active /><Gone><Row who="leo" /></Gone><Row who="noah" /></div>
            <Chat>
                <Message who="maya" time={<Now on="2:15 AM" off="9:41 PM" />}><Now on={<><s>at 6</s>at 8</>} off="at 6" /></Message>
                <Message who="you" time={<Now on="2:16 AM" off="9:42 PM" />}>okay</Message>
            </Chat>
        </div>
    ),

    ShareProtection: () => (
        <div className={cl("art-app", "art-shared")}>
            <span className={cl("art-live")}>LIVE</span>
            <div className={cl("art-side")}><Row who="maya" /><Gone><Row who="leo" /></Gone><Row who="noah" /></div>
            <Chat>
                <Message who="maya" time="9:41 PM">nice stream</Message>
                <Gone><Message who="leo" time="9:42 PM">don't show this</Message></Gone>
            </Chat>
        </div>
    )
};

/** One of them, over the width of what it is in */
export function Art({ of, off, className = "" }: { of: string; off?: boolean; className?: string; }) {
    const Picture = PICTURES[of];
    return <div className={`${cl("art", off ? "art-off" : "art-on")} ${className}`} aria-hidden>{Picture && <Picture />}</div>;
}
