// Inspect Profiles in the real app
import assert from "node:assert/strict";

import { becomes, DM, live, stays, WINDOW } from "./app.mjs";
import { retype } from "./chat.mjs";

const NAME = WINDOW + ' input[aria-label="Display name"]';
const without = (all, was, now) => all.map(name => name === was ? now : name);

live("Profiles", {
    async "a changed name shows everywhere, from the moment Discord is there"(open) {
        const app = await open();
        const all = await app.dms();
        await app.choose(DM, "Cleo", "Inspect Profile");
        await retype(app, "Nobody", NAME);
        await app.click(WINDOW + " button", "Save");
        await becomes(app.dms, without(all, "Cleo", "Nobody"));

        await app.load();
        await stays(app.dms, without(all, "Cleo", "Nobody"));
        assert.deepEqual((await app.seen()).filter(row => row === "Cleo"), [], "never on screen while loading");

        await app.plugin("InspectProfiles", false);
        await becomes(app.dms, all);
        await app.plugin("InspectProfiles", true);
        await becomes(app.dms, without(all, "Cleo", "Nobody"));

        await app.choose(DM, "Nobody", "Inspect Profile");
        await app.click(WINDOW + " button", "Reset Profile");
        await app.click(WINDOW + " button", "Save");
        await becomes(app.dms, all);
        assert.deepEqual(app.sent(), []);
    },

    async "a look saved as a preset can be put on somebody else"(open) {
        const app = await open();
        const all = await app.dms();
        await app.choose(DM, "Cleo", "Inspect Profile");
        await retype(app, "Somebody", NAME);
        await app.click(WINDOW + ' [role="tab"]', "Presets");
        await app.click(WINDOW + ' input[aria-label="Preset name"]');
        await app.type("Mine");
        await app.click(WINDOW + " button", "Steal");
        await app.wanted(WINDOW + ' [class~="vc-cp-row-name"]', "Mine");
        await app.click(WINDOW + " button", "Cancel");
        await becomes(app.windows, []);
        assert.deepEqual(await app.dms(), all, "Cancel keeps nothing of it");

        await app.choose(DM, "Dan", "Inspect Profile");
        await app.click(WINDOW + ' [role="tab"]', "Presets");
        await app.click(WINDOW + " button", "Use");
        await app.click(WINDOW + " button", "Save");
        await becomes(app.dms, without(all, "Dan", "Somebody"));
        await app.load();
        await becomes(app.dms, without(all, "Dan", "Somebody"));
        assert.deepEqual(app.sent(), []);
    }
});
