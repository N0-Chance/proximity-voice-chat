// Run with: node test/smoke.mjs
// Stub just enough of Foundry v14 to load the module and drive its hooks.
const hooks = {};
globalThis.Hooks = {
  on: (n, f) => (hooks[n] ??= []).push(f),
  once: (n, f) => (hooks[n] ??= []).push(f),
  callAll: (n, ...a) => (hooks[n] ?? []).forEach(f => f(...a)),
};
const el = () => ({ classList: { add() {}, toggle(c, v) { this[c] = v; } }, setAttribute() {}, getAttribute() {}, appendChild() {}, append(...k) { this.kids = k; } });
const gmControls = el();
globalThis.document = { hidden: false, createElement: el, addEventListener() {}, querySelector: () => gmControls,
  body: { classList: { toggle() {} } } };
const sheet = () => ({ TABS: { sheet: { tabs: [] } }, PARTS: { a: {}, footer: {} } });
const media = {};
// each element plays a stream with one live audio track, as for a user with a working microphone
const liveStream = () => ({ getAudioTracks: () => [{ enabled: true, readyState: "live", muted: false }] });
const mkMedia = (id) => (media[id] = { tagName: "VIDEO", volume: 1, paused: false, muted: false, srcObject: liveStream(), plays: 0, play() { this.plays++; this.paused = false; return Promise.resolve(); } });
class PointSoundSource {
  constructor(o) { this.o = o; this.data = {}; }
  initialize(d) { Object.assign(this.data, d); if (!d.level) throw new Error("no level"); }
  getVolumeMultiplier(l) { const d = Math.hypot(l.x - this.data.x, l.y - this.data.y); return d > this.data.radius ? 0 : (Math.cos(Math.PI * d / this.data.radius) + 1) / 2; }
}
globalThis.foundry = {
  applications: { sheets: { TokenConfig: sheet(), PrototypeTokenConfig: sheet(), SceneConfig: sheet() } },
  canvas: { sources: { PointSoundSource }, loadTexture: async () => ({}) },
  av: { AVSettings: { AV_MODES: { DISABLED: 0, AUDIO: 1, VIDEO: 2, AUDIO_VIDEO: 3 } } },
  audio: { AudioHelper: { volumeToInput: v => Math.sqrt(v), inputToVolume: v => v * v } },
};
// this suite covers the old audio path (Foundry's camera elements), as for a player who has switched
// "Use the Old Audio Path on This Device" on; test/audio.mjs covers the advanced one
const settings = { legacyAudio: true };
const mkUser = (id, name, isGM) => ({ id, name, isGM, uuid: "User." + id, active: true, isSelf: false, flags: {},
  getFlag(m, k) { return this.flags[k]; }, async setFlag(m, k, v) { this.flags[k] = v; Hooks.callAll("updateUser", this, { flags: { [m]: { [k]: v } } }); } });
const users = [mkUser("gm", "GM", true), mkUser("p1", "Alice", false), mkUser("p2", "Bob", false)];
const mkToken = (id, x, y, userlist, owner) => {
  const doc = { id, name: "Token " + id, uuid: "Scene.s.Token." + id, x, y, elevation: 0, level: "L1", _source: { x, y, elevation: 0 }, parent: null, flags: { "proximity-voice-chat": { userlist } },
    getFlag(m, k) { return this.flags[m]?.[k]; }, getSoundOrigin(d = {}) { return { x: (d.x ?? this.x) + 50, y: (d.y ?? this.y) + 50, elevation: 0 }; },
    getListenerPosition(d = {}) { return this.getSoundOrigin(d); } };
  return { document: doc, owners: owner };
};
const tokens = [mkToken("t1", 0, 0, "User.p1", "p1"), mkToken("t2", 500, 0, "User.p2", "p2"), mkToken("t3", 5000, 0, "", "gm")];
const scene = { tokens: tokens.map(t => t.document), grid: { size: 100 }, flags: {}, getFlag(m, k) { return this.flags[k]; } };
tokens.forEach(t => t.document.parent = scene);
globalThis.game = {
  version: "14.365",
  modules: new Map([["proximity-voice-chat", { version: "test", active: true }]]),
  // the game system's actor types, as PF2e has them
  documentTypes: { Actor: ["character", "npc", "familiar", "hazard", "loot"] },
  settings: { register: (m, k, c) => settings[k] ??= c.default, get: (m, k) => settings[k] },
  i18n: { localize: s => s, format: (s, d) => s + " " + JSON.stringify(d) },
  socket: { on: (n, fn) => socketHandlers.push(fn), emit() {} },
  keybindings: { register() {}, get: () => [] },
  users: Object.assign(users, { get: id => users.find(u => u.id === id) }),
  webrtc: { settings: { world: { mode: 3 }, client: {}, getUser: id => ({ volume: 0.64, muted: false, canBroadcastAudio: true }) }, client: { getConnectedUsers: () => users.map(u => u.id) } },
};
globalThis.canvas = { ready: true, scene, level: { id: "L1" }, tokens: { controlled: [] } };
const notices = [];
globalThis.ui = { webrtc: { getUserVideoElement: id => media[id] ?? mkMedia(id) }, notifications: { info: (msg) => notices.push(msg), error: (msg) => notices.push("ERROR " + msg) } };
const click = async (button) => { await button.onclick({ preventDefault() {}, stopPropagation() {} }); await new Promise(r => setTimeout(r, 5)); };
globalThis.fromUuid = async () => null;

globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, LIMITED: 1, OBSERVER: 2, OWNER: 3 } };
let fails = 0;
const socketHandlers = [];
const receive = message => socketHandlers.forEach(fn => fn(message));
const intervals = []; globalThis.setInterval = (fn) => (intervals.push(fn), 0); // keep node from hanging
// Foundry only creates the canvas global during setup, after module scripts have loaded and timers can fire
const stubCanvas = globalThis.canvas; delete globalThis.canvas;
await import(process.argv[2] ?? new URL("../scripts/proximity-voice-chat.js", import.meta.url).href);
const tick = () => new Promise(r => setTimeout(r, 5));
try { intervals.forEach(fn => fn()); await tick(); console.log("ok   timer before canvas exists doesn't throw"); }
catch (err) { console.log("FAIL timer before canvas exists: " + err); process.exit(1); }
globalThis.canvas = stubCanvas;
Hooks.callAll("init"); Hooks.callAll("i18nInit"); Hooks.callAll("ready");
{ const ok = notices.some(n => n.startsWith("ERROR proximity-voice-chat.UI.StaleScript")); if (!ok) fails++; console.log((ok ? "ok  " : "FAIL") + " version mismatch (module 'test' vs script) raises the stale-script error"); }
const api = game.modules.get("proximity-voice-chat").api;
const expect = (label, got, want) => { const ok = Math.abs(got - want) < 0.01; if (!ok) fails++; console.log((ok ? "ok  " : "FAIL") + " " + label + ": " + got.toFixed(3) + " (want " + want + ")"); };

function becomeUser(id) {
  users.forEach(u => u.isSelf = u.id === id); game.user = game.users.get(id);
  canvas.tokens.ownedTokens = tokens.filter(t => game.user.isGM || t.owners === id).map(t => ({ document: t.document, isOwner: true }));
  canvas.tokens.controlled = [];
  canvas.tokens.placeables = tokens.map(t => ({ document: t.document, isOwner: game.user.isGM || t.owners === id }));
  for (const k in media) delete media[k];
  Hooks.callAll("canvasReady", canvas);
}

// --- GM client: default narrator mode
becomeUser("gm"); Hooks.callAll("renderCameraViews"); await tick();
expect("GM hears Alice by default", media.p1.volume, 0.64);
expect("GM hears Bob by default", media.p2.volume, 0.64);
console.log("     GM buttons attached:", gmControls.kids?.length === 2, "listen active:", gmControls.kids?.[0].classList.active);
// GM opts into proximity listening (by clicking the real button) and selects a far-away monster
const [listenButton, speakButton] = gmControls.kids;
await click(listenButton);
console.log("     listen button now inactive:", listenButton.classList.active === false, "notice:", notices.at(-1));
canvas.tokens.controlled = [{ document: tokens[2].document, isOwner: true }]; Hooks.callAll("controlToken"); await tick();
await new Promise(r => setTimeout(r, 300));
{ const ok = JSON.stringify(users[0].flags.selected_tokens) === JSON.stringify([tokens[2].document.uuid]); if (!ok) fails++; console.log((ok ? "ok  " : "FAIL") + " GM selection is shared through the selected_tokens flag: " + JSON.stringify(users[0].flags.selected_tokens)); }
expect("GM (proximity, far monster) hears Alice", media.p1.volume, 0);
canvas.tokens.controlled = []; Hooks.callAll("controlToken"); await tick();
await new Promise(r => setTimeout(r, 300));// let the deselection be shared before this process switches users
expect("GM (proximity, nothing selected, speaks through nothing) hears nobody", media.p1.volume, 0);
// GM speaks through a token parked next to Alice, nothing selected: listens through that token
const setUserlist = (t, list) => { t.document.flags["proximity-voice-chat"].userlist = list; Hooks.callAll("updateToken", t.document, { flags: { "proximity-voice-chat": { userlist: list } } }); };
tokens[2].document.x = 0; tokens[2].document._source.x = 0;
setUserlist(tokens[2], "User.gm"); await tick();
expect("GM (proximity, nothing selected) hears Alice through the token they speak through", media.p1.volume, 0.64);
expect("GM (proximity, nothing selected) hears Bob at 5 tiles through that token", media.p2.volume, 0.64 * ((Math.cos(Math.PI * 500 / 1200) + 1) / 2) ** 2);
await click(listenButton);
expect("GM hears Bob again after re-enabling global listening", media.p2.volume, 0.64);
await click(speakButton);
console.log("     speak flag after click:", users[0].flags.global_speaker, "notice:", notices.at(-1));
await click(speakButton);
setUserlist(tokens[2], "User.gm");

// --- Alice's client
becomeUser("p1"); await tick();
expect("Alice hears GM (global speaker default)", media.gm.volume, 0.64);
const bobAtDist500 = (Math.cos(Math.PI * 500 / 1200) + 1) / 2;
expect("Alice hears Bob at 5 tiles", media.p2.volume, 0.64 * bobAtDist500 ** 2);
// GM turns global speak off -> Alice's client gets updateUser
users[0].flags.global_speaker = false; Hooks.callAll("updateUser", users[0], { flags: { "proximity-voice-chat": { global_speaker: false } } }); await tick();
expect("Alice hears GM (global speak off) through the GM's token next to her", media.gm.volume, 0.64);
setUserlist(tokens[2], ""); await tick();
expect("Alice hears GM after GM disables global speak and has no token", media.gm.volume, 0);
// the GM selects that token on their client; the shared selection makes them speak through it
users[0].flags.selected_tokens = [tokens[2].document.uuid];
Hooks.callAll("updateUser", users[0], { flags: { "proximity-voice-chat": { selected_tokens: users[0].flags.selected_tokens } } }); await tick();
expect("Alice hears GM through the token the GM has selected", media.gm.volume, 0.64);
users[0].flags.selected_tokens = [];
Hooks.callAll("updateUser", users[0], { flags: { "proximity-voice-chat": { selected_tokens: [] } } }); await tick();
expect("Alice stops hearing GM once the GM deselects it", media.gm.volume, 0);
// Bob walks out of range (simulate animation frame)
tokens[1].document.x = 3000; Hooks.callAll("refreshToken", { document: tokens[1].document, isOwner: false }, { refreshPosition: true }); await tick();
expect("Alice hears Bob after he walks away", media.p2.volume, 0);
// paused element gets resumed when volume returns
media.p2.paused = true; tokens[1].document.x = 0; Hooks.callAll("refreshToken", { document: tokens[1].document, isOwner: false }, { refreshPosition: true }); await tick();
expect("Alice hears Bob next to her", media.p2.volume, 0.64);
{ const ok = media.p2.plays === 1; if (!ok) fails++; console.log((ok ? "ok  " : "FAIL") + " a paused element with audio is resumed when its volume comes back"); }
// an element with no stream (a user with no microphone) has nothing to play: don't keep calling play() on it
media.p2.srcObject = null; media.p2.paused = true; media.p2.plays = 0;
tokens[1].document.x = 10; Hooks.callAll("refreshToken", { document: tokens[1].document, isOwner: false }, { refreshPosition: true }); await tick();
{ const ok = media.p2.plays === 0; if (!ok) fails++; console.log((ok ? "ok  " : "FAIL") + " an element with no stream isn't play()ed"); }
media.p2.srcObject = liveStream(); media.p2.paused = false; tokens[1].document.x = 0;
// background tab: animated doc position stale, _source has destination
document.hidden = true; tokens[1].document.x = 0; tokens[1].document._source.x = 3000;
Hooks.callAll("canvasReady", canvas); await tick();
expect("hidden tab uses Bob's real destination", media.p2.volume, 0);
document.hidden = false;
const check = (label, ok, detail = "") => { if (!ok) fails++; console.log((ok ? "ok  " : "FAIL") + " " + label + (detail ? "  [" + detail + "]" : "")); };
const wait = ms => new Promise(r => setTimeout(r, ms));
// Bob is far from Alice's own token
tokens[1].document.x = 3000; tokens[1].document._source.x = 3000; Hooks.callAll("canvasReady", canvas); await tick();
expect("Alice can't hear Bob from her own token", media.p2.volume, 0);
// fix 4: Alice speaks through a companion token (not hers) parked next to Bob, and listens through it too
tokens[2].document.x = 3000; tokens[2].document._source.x = 3000; setUserlist(tokens[2], "User.p1"); await tick();
expect("Alice hears Bob through a non-owned token she speaks through", media.p2.volume, 0.64);
setUserlist(tokens[2], ""); await tick();
// fix 1: a token on another scene must not become a voice source here
const otherScene = { tokens: [], grid: { size: 100 }, flags: {}, getFlag() {} };
const elsewhere = mkToken("elsewhere", 0, 0, "User.p2", "p2").document; elsewhere.parent = otherScene;
Hooks.callAll("updateToken", elsewhere, { flags: { "proximity-voice-chat": { userlist: "User.p2" } } }); await tick();
check("token on another scene isn't a voice source", !game.modules.get("proximity-voice-chat").api.get_speaking_token_uuids(users[2]).includes(elsewhere.uuid));
expect("Alice still can't hear Bob (no phantom source next to her)", media.p2.volume, 0);
// fix 2: no canvas means only global speakers are heard, not everyone at full volume
users[0].flags.global_speaker = undefined;
canvas.ready = false; Hooks.callAll("canvasTearDown", canvas);
intervals.forEach(fn => fn()); await tick();
expect("no canvas: global-speaking GM still heard", media.gm.volume, 0.64);
expect("no canvas: Bob silent instead of full volume", media.p2.volume, 0);
canvas.ready = true; Hooks.callAll("canvasReady", canvas); await tick();
// fix 3: the GM's shared selection is cleared when their canvas goes away, and on load
becomeUser("gm"); await wait(300);
canvas.tokens.controlled = [{ document: tokens[2].document, isOwner: true }]; Hooks.callAll("controlToken"); await wait(300);
check("GM selection shared", JSON.stringify(users[0].flags.selected_tokens) === JSON.stringify([tokens[2].document.uuid]));
canvas.ready = false; Hooks.callAll("canvasTearDown", canvas); await wait(300);
check("GM selection cleared on scene teardown", JSON.stringify(users[0].flags.selected_tokens) === "[]", JSON.stringify(users[0].flags.selected_tokens));
canvas.ready = true;
users[0].flags.selected_tokens = [tokens[2].document.uuid];// left over from a previous session
becomeUser("gm"); await wait(300);
check("leftover GM selection cleared when the canvas loads", JSON.stringify(users[0].flags.selected_tokens) === "[]", JSON.stringify(users[0].flags.selected_tokens));
becomeUser("p1"); await tick();
// --- 1.4: owners speak through their tokens without being on the speaker list
// Bob's pet sits next to Alice; Bob is far away, and the pet's speaker list is empty
const pet = { id: "pet", type: "npc", ownership: { default: 0, p2: 3 } };
const petToken = mkToken("pet", 0, 0, "", "p2"); petToken.document.baseActor = pet; petToken.document.parent = scene;
scene.tokens.push(petToken.document); canvas.tokens.placeables.push({ document: petToken.document, isOwner: false });
Hooks.callAll("createToken", petToken.document); await tick();
expect("Alice hears Bob through his pet (Owner permission, empty speaker list)", media.p2.volume, 0.64);
pet.ownership = { default: 3 };// "all players" ownership only
Hooks.callAll("updateActor", pet, { ownership: pet.ownership }); await tick();
expect("default 'all players' ownership doesn't make Bob speak through it", media.p2.volume, 0);
users[2].character = pet;// Bob's assigned character
Hooks.callAll("updateUser", users[2], { character: "pet" }); await tick();
expect("an assigned character speaks for its player", media.p2.volume, 0.64);
settings.ownersSpeak = false; Hooks.callAll("canvasReady", canvas); await tick();
expect("with 'Owners Speak Through Their Tokens' off, only the speaker list counts", media.p2.volume, 0);
settings.ownersSpeak = true; users[2].character = null;
// --- an owner taken off one of their tokens (a planted banner) neither speaks nor listens through it
pet.ownership = { default: 0, p2: 3 }; Hooks.callAll("canvasReady", canvas); await tick();
const setExclude = (doc, list) => { doc.flags["proximity-voice-chat"].excludelist = list; Hooks.callAll("updateToken", doc, { flags: { "proximity-voice-chat": { excludelist: list } } }); };
setExclude(petToken.document, "User.p2"); await tick();
expect("Bob, taken off the token he owns, isn't heard through it", media.p2.volume, 0);
setExclude(petToken.document, ""); await tick();
expect("put back, he is again", media.p2.volume, 0.64);
// --- owners only speak through the kinds of actor the GM picks: player characters and NPCs by default
pet.type = "hazard"; Hooks.callAll("canvasReady", canvas); await tick();
expect("Bob isn't heard through a hazard he owns (a planted banner), by default", media.p2.volume, 0);
settings.ownerActorTypes = { hazard: true }; Hooks.callAll("canvasReady", canvas); await tick();
expect("...unless the GM ticks hazards", media.p2.volume, 0.64);
settings.ownerActorTypes = { npc: false }; pet.type = "npc"; Hooks.callAll("canvasReady", canvas); await tick();
expect("...and a GM can untick NPCs too", media.p2.volume, 0);
settings.ownerActorTypes = {}; Hooks.callAll("canvasReady", canvas); await tick();
pet.ownership = { default: 0 };
Hooks.callAll("canvasReady", canvas); await tick();
{
  // Alice's banner stands right next to far-away Bob; with nothing selected she listens through everything she owns
  const base = media.p2.volume;
  const banner = mkToken("banner", tokens[1].document.x, tokens[1].document.y, "", "p1"); banner.document.parent = scene;
  banner.document.baseActor = { id: "flag", type: "npc", ownership: { default: 0, p1: 3 } };
  tokens.push(banner); scene.tokens.push(banner.document);
  becomeUser("p1"); await tick();
  const withBanner = media.p2.volume;
  if (!(withBanner > base + 0.1)) { fails++; console.log("FAIL Alice hears Bob through her own banner, which stands next to him: " + withBanner + " vs " + base); }
  else console.log("ok   Alice hears Bob through her own banner, which stands next to him: " + withBanner.toFixed(3));
  setExclude(banner.document, "User.p1"); await tick();
  expect("taken off her banner, she no longer listens through it", media.p2.volume, base);
  canvas.tokens.controlled = [{ document: banner.document, isOwner: true }]; Hooks.callAll("controlToken"); await tick();
  expect("...unless she selects it", media.p2.volume, withBanner);
  canvas.tokens.controlled = []; Hooks.callAll("controlToken");
  // PF2e Commanderer plants the banner as a hazard: by default it's no listening point for its owner at all
  setExclude(banner.document, ""); banner.document.baseActor.type = "hazard"; Hooks.callAll("canvasReady", canvas); await tick();
  expect("Alice doesn't listen through a banner that's a hazard, with nothing unticked", media.p2.volume, base);
  settings.ownerActorTypes = { hazard: true }; Hooks.callAll("canvasReady", canvas); await tick();
  expect("...unless the GM ticks hazards", media.p2.volume, withBanner);
  settings.ownerActorTypes = {};
  tokens.pop(); scene.tokens.pop();
  becomeUser("p1"); await tick();
}
// --- listen list: Alice rides along through a token next to Bob, even with her own (far) token selected
tokens[1].document.x = 3000; tokens[1].document._source.x = 3000; Hooks.callAll("canvasReady", canvas); await tick();
canvas.tokens.controlled = [{ document: tokens[0].document, isOwner: true }]; Hooks.callAll("controlToken"); await tick();
expect("Alice (own token selected) can't hear far-away Bob", media.p2.volume, 0);
const setListenlist = (t, list) => { t.document.flags["proximity-voice-chat"].listenlist = list; Hooks.callAll("updateToken", t.document, { flags: { "proximity-voice-chat": { listenlist: list } } }); };
tokens[2].document.x = 3000; tokens[2].document._source.x = 3000; Hooks.callAll("canvasReady", canvas);
setListenlist(tokens[2], "User.p1"); await tick();
expect("Alice hears Bob through a token whose listen list includes her, on top of her selected token", media.p2.volume, 0.64);
setListenlist(tokens[2], ""); await tick();
expect("removed from the listen list, she can't", media.p2.volume, 0);
// --- a GM can make another user a global listener (e.g. a recording user)
await game.modules.get("proximity-voice-chat").api.set_global_listener(users[1], true); await tick();
expect("Alice set as a global listener by the GM hears Bob anywhere", media.p2.volume, 0.64);
await game.modules.get("proximity-voice-chat").api.set_global_listener(users[1], false); await tick();
canvas.tokens.controlled = []; Hooks.callAll("controlToken"); await tick();
// --- voice modes change how far a voice carries (default whisper 25%, yell 200% of the 1200px radius)
const moveBob = x => { tokens[1].document.x = x; tokens[1].document._source.x = x; Hooks.callAll("refreshToken", { document: tokens[1].document, isOwner: false }, { refreshPosition: true }); };
const eased = (d, r) => d >= r ? 0 : ((Math.cos(Math.PI * d / r) + 1) / 2);
moveBob(1500); await tick();
expect("Bob 15 tiles away, talking normally: out of range", media.p2.volume, 0);
receive({ action: "voice-mode", from: "p2", mode: "yell" }); await tick();
expect("Bob yelling from 15 tiles away carries to Alice", media.p2.volume, 0.64 * eased(1500, 2400) ** 2);
moveBob(200); await tick();
receive({ action: "voice-mode", from: "p2", mode: "whisper" }); await tick();
expect("Bob whispering 2 tiles away (reach 3 tiles)", media.p2.volume, 0.64 * eased(200, 300) ** 2);
moveBob(400); await tick();
expect("Bob whispering 4 tiles away: out of reach", media.p2.volume, 0);
Hooks.callAll("userConnected", users[2], false); await tick();
check("a user who leaves is back on Normal", game.modules.get("proximity-voice-chat").api.get_voice_mode(users[2]) === "normal");
// Global Speaking wins over the GM's mode
users[0].flags.global_speaker = undefined;
receive({ action: "voice-mode", from: "gm", mode: "whisper" }); await tick();
expect("a whispering GM with Global Speaking on is still heard by everyone", media.gm.volume, 0.64);
receive({ action: "voice-mode", from: "gm", mode: "normal" }); await tick();
// userlist removed via flag update
tokens[1].document.flags["proximity-voice-chat"].userlist = ""; Hooks.callAll("updateToken", tokens[1].document, { flags: { "proximity-voice-chat": { userlist: "" } } }); await tick();
const rows = await game.modules.get("proximity-voice-chat").api.diagnose();
console.log(fails ? fails + " FAILURES" : "ALL PASSED");
process.exit(fails ? 1 : 0);
