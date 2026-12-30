/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { TabBar, useEffect, useState } from "@webpack/common";
import type { ReactNode } from "react";

import { Art } from "./art";
import { cl } from "./classes";
import { ChevronDownIcon, IconComponent } from "./icons";
import { TextButton } from "./native";

/** What these plugins' pages, windows and lists are made of, around Discord's own controls in native.tsx */

/** Draw again whenever `listen` is told that something changed. Hands back how to do it anyway */
export function useRedraw(listen: (changed: () => void) => () => void) {
    const [, redraw] = useState(0);
    const again = () => redraw(n => n + 1);
    useEffect(() => listen(again), []);
    return again;
}

/** What is on a page of settings, from top to bottom */
export const Groups = ({ children }: { children: ReactNode; }) => <div className={cl("groups", "look")}>{children}</div>;

/** A part of a page. The lines in it are as far apart as those of Discord's own settings */
export const Group = ({ title, children }: { title?: string; children: ReactNode; }) => (
    <section className={cl("group")}>
        {title && <h2 className={cl("heading")}>{title}</h2>}
        {children}
    </section>
);

/** Discord's tabs, by id and name */
export const Tabs = ({ tabs, picked, onPick }: { tabs: readonly (readonly [id: string, label: string, icon?: IconComponent])[]; picked: string; onPick(id: any): void; }) => (
    <TabBar type="top" look="brand" className={cl("tabs")} selectedItem={picked} onItemSelect={onPick}>
        {tabs.map(([id, label, Icon]) => <TabBar.Item key={id} id={id} className={cl("tab")}>{Icon && <Icon size="sm" />}{label}</TabBar.Item>)}
    </TabBar>
);

/** Things side by side: a field, and what there is to press for it */
export const Line = ({ children }: { children: ReactNode; }) => <div className={cl("line")}>{children}</div>;

/** A part of a window: its name, what belongs at the other end of that line, and what is in it */
export function Section({ title, action, children }: { title?: string; action?: ReactNode; children?: ReactNode; }) {
    return (
        <section className={cl("section")} aria-label={title}>
            {(title || action) && (
                <div className={cl("head")}>
                    <h3 className={cl("title")}>{title}</h3>
                    {action && <div className={cl("actions")}>{action}</div>}
                </div>
            )}
            {children}
        </section>
    );
}

/** A line under a field. One that warns is about something you may not want */
export const Hint = ({ children, warns }: { children: ReactNode; warns?: boolean; }) =>
    <div className={cl("hint", warns ? "hint-warns" : "")}>{children}</div>;

/** A picture of somebody or somewhere. While there is none, an icon or the first letter of the name */
export function Face({ image, icon: Icon, name, square }: { image?: string | null; icon?: IconComponent; name: string; square?: boolean; }) {
    const shape = square ? "face-square" : "";
    if (image) return <img className={cl("face", shape)} src={image} alt="" />;

    const [letter = "?"] = name.replace(/^#/, "");
    return <div className={cl("face", "face-blank", shape)}>{Icon ? <Icon size="sm" /> : letter.toUpperCase()}</div>;
}

/** One of a list: a picture, a name, maybe a line under that, and what can be done */
export function Row({ detail, children, onClick, open, ...face }: {
    image?: string | null;
    icon?: IconComponent;
    square?: boolean;
    name: string;
    detail?: ReactNode;
    children?: ReactNode;
    /** The row itself opens something */
    onClick?(): void;
    /** What it opens is right under it, and this is whether it does right now */
    open?: boolean;
}) {
    return (
        <div
            className={cl("row", onClick ? "row-click" : "")}
            {...onClick && {
                role: "button",
                tabIndex: 0,
                "aria-expanded": open,
                onClick,
                onKeyDown: (event: any) => event.key === "Enter" && event.target === event.currentTarget && onClick()
            }}
        >
            <Face {...face} />
            <div className={cl("row-text")}>
                <div className={cl("row-name")}>{face.name}</div>
                {detail && <div className={cl("row-detail")}>{detail}</div>}
            </div>
            {children && <div className={cl("actions")} onClick={event => event.stopPropagation()}>{children}</div>}
            {open !== undefined && <ChevronDownIcon className={cl("chevron", open ? "chevron-open" : "")} />}
        </div>
    );
}

/** A list that shows its first few and a way to the rest */
export function Rows({ children, first = 8 }: { children: ReactNode[]; first?: number; }) {
    const [all, setAll] = useState(false);
    const isLong = children.length > first + 1;

    return (
        <div className={cl("rows")}>
            {isLong && !all ? children.slice(0, first) : children}
            {isLong && <div className={cl("rest")}><TextButton text={all ? "Show less" : `Show all ${children.length}`} onClick={() => setAll(!all)} /></div>}
        </div>
    );
}

/** What a page says when there is nothing on it */
export const Empty = ({ art, title, text }: { art: string; title: string; text: string; }) => (
    <div className={cl("empty")}>
        <Art of={art} className={cl("empty-art")} />
        <h3 className={cl("title")}>{title}</h3>
        <div className={cl("hint")}>{text}</div>
    </div>
);
