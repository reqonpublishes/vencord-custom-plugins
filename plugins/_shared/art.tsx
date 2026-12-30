/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./art.css";

import { React } from "@webpack/common";
import type { ReactNode } from "react";

import { cl } from "./classes";
import { BoltIcon, ChatIcon, EyeOffIcon, GavelIcon, IconComponent, MailIcon, PencilIcon, PersonAddIcon, PhoneIcon, PhoneOffIcon, RefreshIcon, StarIcon } from "./icons";

/**
 * A drawing for each plugin: a small piece of Discord, with what the plugin does to it in the colors
 * of the theme. They are drawn in 240 by 112, and what is around that is only background.
 */

/** Skin, shirt and backdrop of the people in them */
const PEOPLE = [
    ["#ffd9b8", "#ff7a59", "#3c4d8f"],
    ["#c98d63", "#ffd166", "#17726d"],
    ["#ffe3cd", "#7c5cff", "#d8587e"],
    ["#8a5a3c", "#5ad1a4", "#6a47b8"],
    ["#f3c39c", "#4aa8ff", "#c77721"]
];

const Person = ({ who = 0, x, y, r }: { who?: number; x: number; y: number; r: number; }) => {
    const id = React.useId();
    const [skin, shirt, back] = PEOPLE[who % PEOPLE.length];
    return (
        <g transform={`translate(${x} ${y}) scale(${r / 20})`}>
            <clipPath id={id}><circle r="20" /></clipPath>
            <g clipPath={`url(#${id})`}>
                <circle r="20" fill={back} />
                <ellipse cy="21" rx="15" ry="12" fill={shirt} />
                <circle cy="-2" r="8.5" fill={skin} />
                <path d="M-9.5-2C-10-12-4-14 1-13 7-13 10-9 9.5-2 7-4 6-7 4-8 0-6-5-7-9.5-2Z" fill="#2b2230" />
            </g>
        </g>
    );
};

/** Words, as a bar */
const Words = ({ x, y, w, h = 6, strong }: { x: number; y: number; w: number; h?: number; strong?: boolean; }) =>
    <rect x={x} y={y} width={w} height={h} rx={h / 2} className={strong ? "strong" : "words"} />;

const Panel = ({ x, y, w, h, r = 12, className = "panel" }: { x: number; y: number; w: number; h: number; r?: number; className?: string; }) =>
    <rect x={x} y={y} width={w} height={h} rx={r} className={className} />;

/** An icon by itself, or on a round button */
const Sign = ({ icon: Icon, x, y, size = 16 }: { icon: IconComponent; x: number; y: number; size?: number; }) =>
    <g transform={`translate(${x - size / 2} ${y - size / 2})`}><Icon width={size} height={size} /></g>;

const Button = ({ icon, x, y, r = 14, className = "accent" }: { icon: IconComponent; x: number; y: number; r?: number; className?: string; }) => (
    <g className="on">
        <circle cx={x} cy={y} r={r} className={className} />
        <Sign icon={icon} x={x} y={y} size={r * 1.15} />
    </g>
);

/** Where something would be */
const Gone = ({ x, y, w, h, r = 8 }: { x: number; y: number; w: number; h: number; r?: number; }) => <Panel x={x} y={y} w={w} h={h} r={r} className="gone" />;

/** Somebody's message */
const Message = ({ who, x = 44, y, w }: { who: number; x?: number; y: number; w: number; }) => (
    <>
        <Person who={who} x={x + 11} y={y + 11} r={11} />
        <Words x={x + 30} y={y + 2} w={34} strong />
        <Words x={x + 30} y={y + 14} w={w} />
    </>
);

const Plus = ({ x, y, r = 11 }: { x: number; y: number; r?: number; }) => (
    <g>
        <circle cx={x} cy={y} r={r} className="accent" />
        <path d={`M${x - r * .45} ${y}h${r * .9}M${x} ${y - r * .45}v${r * .9}`} className="line-on" />
    </g>
);

const Badge = ({ x, y, says }: { x: number; y: number; says: string; }) => {
    const w = 12 + says.length * 7;
    return (
        <g>
            <rect x={x - w / 2 - 3} y={y - 13} width={w + 6} height={26} rx="13" className="ground" />
            <rect x={x - w / 2} y={y - 10} width={w} height={20} rx="10" fill="#f23f43" />
            <text x={x} y={y + 4.5} className="says">{says}</text>
        </g>
    );
};

const DRAWINGS: Record<string, () => ReactNode> = {
    InspectMessages: () => (
        <>
            <Panel x={30} y={24} w={180} h={64} />
            <Person who={0} x={56} y={50} r={14} />
            <Words x={80} y={38} w={44} strong />
            <rect x={77} y={51} width={92} height={16} rx="4" className="soft" />
            <rect x={80} y={56} width={84} height={6} rx="3" className="accent" />
            <path d="M171 49v20" className="line" />
            <Words x={80} y={74} w={56} />
            <Button icon={PencilIcon} x={204} y={84} />
        </>
    ),

    InspectProfiles: () => (
        <>
            <Panel x={78} y={10} w={84} h={112} />
            <path d="M78 22a12 12 0 0 1 12-12h60a12 12 0 0 1 12 12v22H78Z" className="accent" />
            <circle cx="101" cy="46" r="17" className="ground" />
            <Person who={2} x={101} y={46} r={14} />
            <Words x={88} y={70} w={46} strong h={7} />
            <Words x={88} y={84} w={62} />
            <Words x={88} y={96} w={40} />
            {["#ff6b6b", "#ffd166", "#4ad6a7", "#5aa9ff"].map((color, i) => <circle key={color} cx={[42, 54, 190, 204][i]} cy={[38, 74, 34, 70][i]} r={[9, 6, 6, 9][i]} fill={color} />)}
            <Sign icon={StarIcon} x={150} y={56} size={14} />
        </>
    ),

    HideMessages: () => (
        <>
            <Message who={1} y={10} w={96} />
            <Gone x={38} y={42} w={164} h={30} />
            <Button icon={EyeOffIcon} x={120} y={57} r={12} />
            <Message who={3} y={80} w={70} />
        </>
    ),

    HideDMs: () => (
        <>
            <Panel x={46} y={10} w={124} h={104} />
            <Person who={0} x={66} y={29} r={10} /><Words x={84} y={26} w={56} strong />
            <Gone x={54} y={46} w={108} h={26} />
            <Person who={4} x={66} y={91} r={10} /><Words x={84} y={88} w={44} strong />
            <g transform="rotate(5 160 60)">
                <Panel x={92} y={42} w={112} h={30} r={8} className="card" />
                <Person who={2} x={109} y={57} r={10} /><Words x={126} y={54} w={40} strong />
            </g>
            <Button icon={EyeOffIcon} x={204} y={52} r={13} />
        </>
    ),

    HideFriends: () => (
        <>
            <Person who={1} x={46} y={56} r={18} />
            <Person who={3} x={82} y={56} r={18} />
            <circle cx="123" cy="56" r="21" className="gone" />
            <Button icon={EyeOffIcon} x={123} y={56} r={13} />
            <Person who={0} x={164} y={56} r={18} />
            <Person who={4} x={200} y={56} r={18} />
        </>
    ),

    HideServers: () => (
        <>
            {["#5aa9ff", "", "#4ad6a7", "#ffb347"].map((color, i) => color
                ? <g key={i}><rect x={28 + i * 48} y={36} width="40" height="40" rx="13" fill={color} /><path d={["M40 60c4-14 12-14 16 0", "", "M136 50h16M136 58h10M136 66h14", "M184 64l8-16 8 16Z"][i]} className="line-on" /></g>
                : <Gone key={i} x={77} y={37} w={38} h={38} r={13} />)}
            <Button icon={EyeOffIcon} x={96} y={56} r={12} />
        </>
    ),

    HideCall: () => (
        <>
            <Panel x={34} y={20} w={172} h={72} />
            <circle cx="98" cy="48" r="20" className="gone" /><circle cx="142" cy="48" r="20" className="gone" />
            <g opacity=".35"><Person who={1} x={98} y={48} r={16} /><Person who={2} x={142} y={48} r={16} /></g>
            <Button icon={PhoneOffIcon} x={120} y={86} r={15} />
        </>
    ),

    FakeMessages: () => (
        <>
            <Message who={1} y={8} w={80} />
            <Panel x={36} y={38} w={168} h={36} r={10} className="soft" />
            <Person who={0} x={55} y={56} r={11} />
            <rect x={74} y={47} width={34} height={6} rx="3" className="accent" />
            <rect x={74} y={59} width={104} height={6} rx="3" className="accent" />
            <Plus x={204} y={38} />
            <Message who={1} y={84} w={58} />
        </>
    ),

    FakeFriends: () => (
        <>
            <path d="M62 56h36M142 56h36" className="dashes" />
            <Person who={3} x={46} y={56} r={16} /><Person who={1} x={194} y={56} r={16} />
            <circle cx="120" cy="56" r="33" className="accent" /><circle cx="120" cy="56" r="29" className="ground" />
            <Person who={2} x={120} y={56} r={26} />
            <Plus x={144} y={80} r={12} />
        </>
    ),

    FakeCalls: () => (
        <>
            <Panel x={30} y={30} w={180} h={52} />
            <circle cx="60" cy="56" r="15" fill="#23a55a" />
            <g className="on"><Sign icon={PhoneIcon} x={60} y={56} size={16} /></g>
            <Words x={84} y={45} w={62} strong /><Words x={84} y={59} w={44} />
            <Person who={0} x={170} y={56} r={12} /><Person who={3} x={188} y={56} r={12} />
            <Plus x={208} y={32} />
        </>
    ),

    FakeTime: () => (
        <>
            <g opacity=".45"><circle cx="66" cy="58" r="27" className="panel" /><path d="M66 42v16l10 6" className="line-quiet" /></g>
            <path d="M88 24c22-16 46-12 58 2" className="dashes" /><path d="m148 16 0 12-12-2" className="line" />
            <circle cx="162" cy="62" r="36" className="accent" /><circle cx="162" cy="62" r="30" className="ground" />
            {[0, 90, 180, 270].map(turn => <path key={turn} d="M162 36v4" transform={`rotate(${turn} 162 62)`} className="line-quiet" />)}
            <path d="M162 62 148 50M162 62l14-10" className="line" /><circle cx="162" cy="62" r="3" className="accent" />
        </>
    ),

    FakeNotifications: () => (
        <>
            <Panel x={40} y={26} w={68} h={68} r={18} /><Sign icon={PersonAddIcon} x={74} y={60} size={36} /><Badge x={106} y={30} says="99" />
            <Panel x={136} y={26} w={68} h={68} r={18} /><Sign icon={MailIcon} x={170} y={60} size={36} /><Badge x={202} y={30} says="7" />
        </>
    ),

    FakeMod: () => (
        <>
            <Panel x={24} y={34} w={76} h={50} r={10} /><Words x={36} y={46} w={40} strong /><Words x={36} y={58} w={52} /><Words x={36} y={70} w={32} />
            <Panel x={140} y={34} w={76} h={50} r={10} /><Words x={164} y={46} w={40} strong /><Words x={164} y={58} w={40} /><Words x={164} y={70} w={28} />
            <path d="M120 8 150 20v28c0 26-14 42-30 50-16-8-30-24-30-50V20Z" className="accent" />
            <g className="on"><Sign icon={GavelIcon} x={120} y={50} size={34} /></g>
        </>
    ),

    Bookmarks: () => (
        <>
            <g transform="rotate(-6 80 60)"><Panel x={46} y={26} w={90} h={64} /><Person who={4} x={70} y={50} r={12} /></g>
            <Panel x={84} y={20} w={112} h={76} className="card" />
            <Person who={2} x={112} y={50} r={16} /><Words x={96} y={76} w={52} strong /><Words x={136} y={46} w={24} />
            <path d="M166 14h20v38l-10-8-10 8Z" className="accent" />
        </>
    ),

    QuietDMs: () => (
        <>
            <Panel x={30} y={14} w={130} h={104} />
            {[0, 1, 3].map((who, i) => <g key={who}><Person who={who} x={50} y={34 + i * 28} r={10} /><Words x={68} y={31 + i * 28} w={[54, 40, 48][i]} strong /></g>)}
            <path d="M132 40h70a12 12 0 0 1 12 12v24a12 12 0 0 1-12 12h-52l-14 12V88a12 12 0 0 1-12-12V52a12 12 0 0 1 8-12Z" className="accent" />
            <path d="M140 58h56M140 70h36" className="line-on" />
        </>
    ),

    CallLength: () => (
        <>
            <Panel x={36} y={30} w={168} h={52} r={26} />
            <circle cx="62" cy="56" r="16" fill="#23a55a" /><g className="on"><Sign icon={PhoneIcon} x={62} y={56} size={17} /></g>
            <text x="116" y="63" className="time">1:22:26</text>
            {[10, 22, 14, 26, 12].map((h, i) => <rect key={i} x={158 + i * 7} y={56 - h / 2} width="4" height={h} rx="2" className="accent" />)}
        </>
    ),

    QuickRestart: () => (
        <>
            <path d="M154 38A38 38 0 1 0 158 62" className="ring" /><path d="M160 20v22h-22" className="ring" />
            <circle cx="120" cy="56" r="25" className="accent" /><g className="on"><Sign icon={BoltIcon} x={120} y={56} size={32} /></g>
            <path d="M36 44h24M28 58h26M40 72h18" className="line-quiet" />
        </>
    ),

    Performance: () => (
        <>
            <path d="M70 90a50 50 0 1 1 100 0" className="track" /><path d="M70 90a50 50 0 0 1 80-40" className="ring" />
            <path d="m120 90 24-32" className="line-strong" /><circle cx="120" cy="90" r="7" className="accent" />
        </>
    ),

    CloudSync: () => (
        <>
            <Panel x={30} y={22} w={96} h={62} r={8} className="card" /><Message who={0} x={42} y={34} w={34} /><Message who={1} x={42} y={60} w={24} /><path d="M66 96h24" className="line-quiet" />
            <Panel x={172} y={16} w={44} h={82} r={10} className="card" /><Person who={0} x={194} y={38} r={9} /><Words x={182} y={56} w={24} strong /><Words x={182} y={68} w={24} /><Words x={182} y={80} w={16} />
            <Button icon={RefreshIcon} x={149} y={56} r={16} />
        </>
    ),

    /** Every plugin at once */
    All: () => (
        <>
            <Panel x={14} y={12} w={212} h={112} className="card" />
            <path d="M14 24a12 12 0 0 1 12-12h22v112H14Z" className="panel" />
            {["#5aa9ff", "#ffb347", "#4ad6a7"].map((color, i) => <rect key={color} x="22" y={22 + i * 28} width="20" height="20" rx="7" fill={color} />)}
            {[1, 2, 4].map((who, i) => <g key={who}><Person who={who} x={64} y={32 + i * 28} r={9} /><Words x={78} y={29 + i * 28} w={[28, 20, 26][i]} strong /></g>)}
            <Message who={0} x={124} y={22} w={56} />
            <rect x="118" y="50" width="98" height="30" rx="8" className="soft" /><Person who={2} x={134} y={65} r={10} /><rect x="152" y="56" width="30" height="6" rx="3" className="accent" /><rect x="152" y="67" width="54" height="6" rx="3" className="accent" />
            <Message who={0} x={124} y={90} w={40} />
        </>
    ),

    ShareProtection: () => (
        <>
            <Panel x={58} y={10} w={124} h={78} r={10} className="card" /><path d="M98 100h44M120 88v12" className="line-quiet" />
            <Message who={3} x={72} y={22} w={56} /><Message who={1} x={72} y={52} w={40} />
            <path d="M182 34 208 44v22c0 22-12 34-26 40-14-6-26-18-26-40V44Z" className="accent" /><g className="on"><Sign icon={EyeOffIcon} x={182} y={70} size={26} /></g>
        </>
    )
};

/** What stands in for a plugin that has none */
const Spare = () => <><Panel x={70} y={20} w={100} h={72} /><Sign icon={ChatIcon} x={120} y={56} size={36} /></>;

/** One of them, over the width of what it is in. Without color while `off` */
export function Art({ of, off, className = "" }: { of: string; off?: boolean; className?: string; }) {
    const id = React.useId();
    const Drawing = DRAWINGS[of] ?? Spare;

    return (
        <div className={cl("art", off ? "art-off" : "") + " " + className} aria-hidden>
            <svg viewBox="0 0 240 112" style={{ "--vc-cp-paint": `url(#${id})` } as any}>
                <defs>
                    <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0" style={{ stopColor: "var(--vc-cp-from)" }} />
                        <stop offset="1" style={{ stopColor: "var(--vc-cp-to)" }} />
                    </linearGradient>
                </defs>
                <Drawing />
            </svg>
        </div>
    );
}

