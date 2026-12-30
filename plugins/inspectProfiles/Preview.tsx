/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { PencilIcon } from "../_shared/icons";
import { write } from "../_shared/time";
import { badgesFor } from "./badges";
import { decorationPicture } from "./Collectibles";
import { usePicture } from "./picture";
import { badgeIcon, cl, customStatusOf, Edit, plainAvatar, realOf, statusOf } from "./profile";
import { pictureUrl } from "./rewrite";
import { serviceOf } from "./services";
import { NOTHING } from "./store";

const hex = (colour: number) => "#" + (colour & 0xffffff).toString(16).padStart(6, "0");

/** Whether dark writing reads better on a colour than light - the usual contrast rule */
function isLight(colour: number) {
    const [r, g, b] = [colour >> 16, colour >> 8, colour].map(part => {
        const c = (part & 255) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179;
}

/** Markdown as it would read once drawn, which is all this needs */
const unmark = (text: string) => text.replace(/(\*\*|__|~~|\*|_)(.+?)\1/g, "$2");

/** The profile as it would show. A click on the banner or the avatar changes that, and so does a picture dropped there */
export function Preview({ userId, look, set }: Edit) {
    const { user, profile, ...real } = realOf(userId);
    const pickAvatar = usePicture("avatar", avatar => set({ avatar }));
    const pickBanner = usePicture("banner", banner => set({ banner }));

    const avatar = look.avatar === NOTHING ? plainAvatar(userId) : pictureUrl(look.avatar) ?? real.avatar;
    const banner = look.banner === NOTHING ? null : pictureUrl(look.banner) ?? real.banner;
    const ring = look.decoration ? { asset: look.decoration, skuId: look.decorationSku } : user?.avatarDecorationData;
    const decoration = ring && ring.asset !== NOTHING && decorationPicture(ring.asset, ring.skuId, true);

    const [from, to]: number[] = look.themeColors ?? profile?.themeColors ?? [];
    const badges = badgesFor(profile?.badges ?? [], look.badges ?? real.badges);
    const custom = customStatusOf(userId, look);
    const emoji = typeof custom?.emoji === "string" ? custom.emoji : custom?.emoji?.id ? "" : custom?.emoji?.name;
    const says = [emoji, custom?.text].filter(Boolean).join(" ");
    const pronouns = look.pronouns ?? profile?.pronouns;
    const bio = look.bio ?? profile?.bio;
    const connections: any[] = look.connections ?? profile?.connectedAccounts ?? [];

    return (
        <div
            // Discord's own class for a theme, so everything on the card is light or dark with its colours
            className={cl("card") + (to === undefined ? "" : ` theme-${isLight(from) ? "light" : "dark"}`)}
            style={to === undefined ? undefined : { background: `linear-gradient(${hex(from)}, ${hex(to)})` }}
        >
            <button
                type="button"
                aria-label="Change Banner"
                className={cl("banner", "picture", pickBanner.isOver || pickBanner.isBusy ? "picture-over" : "")}
                style={{ backgroundImage: banner ? `url("${banner}")` : undefined, backgroundColor: from === undefined ? undefined : hex(from) }}
                {...pickBanner.target}
            >
                <span className={cl("change")}><PencilIcon size="sm" /></span>
            </button>

            <div className={cl("head")}>
                <div className={cl("avatar")}>
                    <button
                        type="button"
                        aria-label="Change Avatar"
                        className={cl("picture", "avatar-picture", pickAvatar.isOver || pickAvatar.isBusy ? "picture-over" : "")}
                        style={{ backgroundImage: `url("${avatar}")` }}
                        {...pickAvatar.target}
                    >
                        <span className={cl("change")}><PencilIcon size="sm" /></span>
                    </button>
                    {decoration && <img className={cl("decoration")} src={decoration} alt="" />}
                    <span className={cl("status", `dot-${statusOf(userId, look)}`)} />
                </div>
                {!!badges.length && (
                    <div className={cl("worn-badges")}>
                        {badges.map((badge, i) => <img key={badge.icon + i} src={badgeIcon(badge.icon)} title={badge.description} alt={badge.description} />)}
                    </div>
                )}
            </div>

            <div className={cl("body")}>
                <div className={cl("name")}>{look.globalName || real.name}</div>
                <div>{[look.username || user?.username, pronouns].filter(Boolean).join(" • ")}</div>
                {says && <div>{says}</div>}
                {bio && <div className={cl("bio")}>{unmark(bio)}</div>}

                <div className={cl("small")}>Member Since</div>
                <div>{write(look.memberSince ?? real.since, { day: "numeric", month: "short", year: "numeric" })}</div>

                {!!connections.length && (
                    <>
                        <div className={cl("small")}>Connections</div>
                        {connections.map(({ type, id, name }) => (
                            <div key={type + id} className={cl("connection")}>
                                <img src={serviceOf(type).logo} alt="" />{name}
                            </div>
                        ))}
                    </>
                )}
            </div>
        </div>
    );
}
