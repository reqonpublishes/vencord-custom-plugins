// Ada's chat, and words for what is on screen in it.
import { MESSAGE, WINDOW } from "./app.mjs";
import { dmOf, message } from "./world.mjs";

export const ADA = dmOf(0);
export const path = "/channels/@me/" + ADA;
/** What it says, from top to bottom. The second and the fifth are yours */
export const ALL = ["are you around later?", "yes, after six", "great", "bring the red one", "found it", "see you soon"];

export const LIST = '[data-list-id="chat-messages"]';
export const CHAT = LIST + " ";
export const ROW = CHAT + '[id^="chat-messages-"]';
export const BOX = '[role="textbox"][aria-label^="Message"]';
/** What a search found */
export const FOUND = '[class*="searchResult"] ';

export const user = (account, id) => account.ready.users.find(one => one.id === id);
/** One more message for that chat */
export const from = (account, id, text, at, more) => message(ADA, user(account, id), text, at, { channel_type: 1, ...more });

const plain = text => text.replace(/ ?\(edited\).*$/, "");
const QUOTE = '[id^="message-reply-context-"]';
/** What you see in the chat, top to bottom. An edited one without its mark */
export const said = app => async () => (await app.texts(`${CHAT}${MESSAGE}:not(${QUOTE} *)`)).map(plain);
/** The lines above replies: what each says it answers */
export const answered = app => async () => (await app.texts(`${CHAT}${QUOTE} ${MESSAGE}`)).map(plain);
/** When the messages show as sent, by what they say. Not every one says when: some are right under another from the same person */
export const times = app => () => app.run((row, quote) => {
    const own = (one, selector) => [...one.querySelectorAll(selector)].find(found => !found.closest(quote));
    return Object.fromEntries([...document.querySelectorAll(row)]
        .map(one => [own(one, '[id^="message-content-"]')?.textContent, +new Date(own(one, "time")?.dateTime)])
        .filter(([, at]) => at));
}, ROW, QUOTE);

/** Put another text in the open window */
export async function retype(app, text, box = WINDOW + " textarea") {
    await app.click(box);
    await app.run(box => document.querySelector(box).select(), box);
    await app.type(text);
}

/** Flip a switch in the open window, by what stands beside it */
export const flip = (app, title) => app.run((all, title) => {
    const has = one => one.querySelector('input[type="checkbox"], [role="switch"]');
    const rows = [...document.querySelectorAll(all)].filter(one => one.textContent.startsWith(title) && has(one));
    has(rows.at(-1)).click();
}, WINDOW + " div", title);

/** Set the day and time in the open window, as picking them does */
export const setTime = (app, ms) => app.run((box, ms) => {
    const one = document.querySelector(box);
    let fiber = one[Object.keys(one).find(key => key.startsWith("__reactFiber$"))];
    while (!("withTime" in fiber.memoizedProps)) fiber = fiber.return;
    fiber.memoizedProps.onChange(ms);
}, WINDOW + ' [class~="vc-cp-date"]', ms);

/** Pick one of the choices in the open window */
export const pick = (app, name) => app.click(WINDOW + ' [class*="vc-cp-section"] :is([role="radio"], [role="option"], [role="row"], button)', name);

/** Type the words to hide, and close that window */
export async function hideWords(app, ...words) {
    await app.click(WINDOW + ' [aria-label="Words"]');
    for (const word of words) {
        await app.type(word);
        await app.key("Enter");
    }
    await app.click(WINDOW + " button", "Apply");
}

/** Search in this chat */
export async function search(app, text) {
    await app.click('[aria-label="Search ada_x"]');
    await app.type(text);
    await app.key("Enter");
    // what Discord suggests can stay open over what it found, until something else is clicked
    await app.click(BOX);
}

/** What a search found. On a busy PC Discord itself can miss that the results are in, with every plugin of ours off too */
export async function found(app, look) {
    const rows = await look();
    if (!rows.length) await app.run(() => window.Vencord.Webpack.findByProps("connectStores", "Store").Store.getAll().filter(store => store.getName() === "SearchMessageStore").forEach(store => store.emitChange()));
    return rows;
}
