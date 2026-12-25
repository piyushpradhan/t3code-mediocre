import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Electron from "electron";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { VoiceReplyAvatar } from "@t3tools/contracts/ipc";
import { SPEECH_SYNTHESIS_MAX_CHARS } from "@t3tools/contracts/speech";

import * as ElectronApp from "../../electron/ElectronApp.ts";
import * as ElectronWindow from "../../electron/ElectronWindow.ts";
import * as DesktopWindow from "../../window/DesktopWindow.ts";
import * as DesktopIpc from "../DesktopIpc.ts";
import {
  HIDE_VOICE_RECORDING_CHANNEL,
  IS_APP_FOCUSED_CHANNEL,
  PLAY_VOICE_REPLY_CHANNEL,
  SHOW_VOICE_RECORDING_CHANNEL,
  STOP_VOICE_REPLY_CHANNEL,
  UPDATE_VOICE_RECORDING_CHANNEL,
  APP_FOCUS_CHANGED_CHANNEL,
  VOICE_ASSISTANT_SHORTCUT_CHANNEL,
  VOICE_RECORDING_STOP_CHANNEL,
  VOICE_REPLY_SHORTCUT_CHANNEL,
} from "../channels.ts";
import { VOICE_BEAM_SCRIPT } from "./voiceBeamScript.ts";
import { VOICE_REPLY_FACE_SVG } from "./voiceReplyFace.ts";

const PANEL_WIDTH = 340;
const PILL_HEIGHT = 64;
const MARGIN = 16;
// Option+Space on macOS, as other voice apps use; rarely bound elsewhere, so it steals nothing common.
const talkAccelerator = (platform: NodeJS.Platform) =>
  platform === "darwin" ? "Alt+Space" : "Control+Alt+Space";
const newRequestAccelerator = (platform: NodeJS.Platform) =>
  platform === "darwin" ? "Alt+Shift+Space" : "Control+Alt+Shift+Space";
const talkLabel = (platform: NodeJS.Platform) =>
  platform === "darwin" ? "⌥Space" : "Ctrl+Alt+Space";
const TRAY_ICON = [
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAyklEQVR4nKySQQrCMBBFm+pWdOUFXHsBN7bXELr3EqJexr1eoJ5AF15AcCeI6FrRH/iBJMykBf3wmDQzf5g0ybMf1UnkhmAOJuACnlKRSZhPjFZXMGYMlCsNKs/sGlZSYVf2Z72We+oErfX3Bh9QNHiCGu0fHIS9I1hxvdcmsIkl2IEFeBG73oIpWPuG+B0UoGajMsrVzJeZN4H0kFwTqzN4gxG/A7N0BHcMw1FvYECjic3aBL42jDOtQLsFJ3tl91RB0wR9xodW8AUAAP//PTYkWAAAAAZJREFUAwCGnyGODoDGgAAAAABJRU5ErkJggg==",
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABcklEQVR4nOyWQU7DMBBFfwsSR0BCArHkFrhXQMCaG7CAfcuGbmADJ2AN4gaoRhVHYMOOPWdomCGTZoqw44kjVUh50ldG1ow9mXFiD7Fmhlgz/zaBY9KctBDNZczMBuxck+5Ie6SBiO1T0hbpxTDXT7AFfsvHBp8T0hMSsbbgvCOfJdYKLBJiChhebBM2Bh35LOn/A30CsQQcusGhRQKONEP5STnkLR6dJ6UFTtlFgn8RiHVomcChst8S/EM+/q/B2E+jUIEjsa1nQdG0VqwCXp4Odfl44mkkZop68YkavwoFxI7jT9KZ2PukB7H5uH0n7ZB2ZYzLfkG6V/EzZb+iRQuqSZzYHnUrmtBx/PaTkGPTJtSlcyh7Oon4u1+LMz7in3RyOayWs4KTOxB7W/lqRl0kUE3MGif6e5QJ+ibH1PuAx+pk49yFK6w3Is0Nyp3P3JIu0QLrjUjzEbBN9PeBnBZ8BWwTOZuQOZLnM1qSm0A23wAAAP//W3Dv8wAAAAZJREFUAwCKhEBHynsVWwAAAABJRU5ErkJggg==",
] as const;

const ICON = (path: string) =>
  `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
const ICONS = {
  stop: '<span class="square"></span>',
  close: ICON('<path d="M18 6 6 18M6 6l12 12"/>'),
  finish: ICON('<path d="M20 6 9 17l-5-5"/>'),
  mic: ICON(
    '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4"/>',
  ),
};

/**
 * One floating panel for both spoken replies and recordings, so answering a reply keeps its words
 * on screen. The page talks back through its title (`<n>:<event>`) because it runs sandboxed with
 * no preload: `size:<px>` fits the window to its content, and `close`, `finish` and `reply` are
 * its buttons. The panel plays the audio itself, so its visualizer reads the real signal.
 */
const panelHtml = (
  replyLabel: string,
) => `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<style>
html,body{margin:0;height:100%;overflow:hidden;background:transparent;font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;user-select:none;-webkit-font-smoothing:antialiased}
#stack{position:absolute;left:0;right:0;bottom:0;display:flex;flex-direction:column;align-items:flex-start;gap:6px;opacity:0;transform:translateY(10px) scale(.97);transform-origin:100% 100%;transition:opacity .2s ease-out,transform .32s cubic-bezier(.2,.9,.25,1.1)}
#stack.in{opacity:1;transform:none}
#stack.leaving{opacity:0;transform:translateY(8px) scale(.98);transition-duration:.16s}
#caption{max-width:calc(100% - 24px);margin-left:6px;padding:2px 9px;border-radius:999px;background:rgba(24,24,27,.82);color:rgba(255,255,255,.6);font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;animation:fade .24s ease-out both}
#caption:empty{display:none}
#bubbles{align-self:stretch;display:flex;flex-direction:column;align-items:flex-start;gap:2px;max-height:300px;overflow-y:auto;scrollbar-width:none;padding:0 6px 0 14px}
#bubbles::-webkit-scrollbar{display:none}
#bubbles:empty{display:none}
#bubbles[data-overflow]{mask-image:linear-gradient(transparent,#000 28px)}
.bubble{position:relative;isolation:isolate;margin:0;max-width:calc(100% - 28px);padding:7px 12px;border-radius:18px;background:#262629;color:#fff;user-select:text;transform-origin:0 100%;animation:pop .34s cubic-bezier(.2,.9,.25,1.15) both}
.bubble:last-child::before{content:"";position:absolute;z-index:-1;left:-8px;bottom:0;width:28px;height:20px;background:inherit;mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 28 20'%3E%3Cpath d='M8 0H28V20H4C2.6 20 1.2 19.7 0 19.1C5.2 17.9 8 14.6 8 8.5Z'/%3E%3C/svg%3E") center/contain no-repeat}
#pill{position:relative;align-self:stretch;height:${PILL_HEIGHT}px;display:flex;align-items:center;gap:8px;padding:0 8px 0 6px;border-radius:999px;background:#18181b;isolation:isolate;-webkit-app-region:drag;box-sizing:border-box}
#pill[data-mode=recording]{padding-left:18px}
#pill[data-mode=recording] :is(#face,#reply),#pill[data-mode=reply] :is(#dot,#copy){display:none}
#face{flex:none;width:52px;height:52px;overflow:hidden;border-radius:999px;background:#fff}
#face>*{display:block;width:100%;height:100%;object-fit:cover}
#face:has(img){background:transparent}
#dot{flex:none;width:8px;height:8px;border-radius:999px;background:#ef4444;transition:background .2s}
#pill[data-sending] #dot{background:rgba(255,255,255,.4)}
#copy{flex:1;min-width:0;line-height:15px}
#title,#project{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#title{color:#fff;font-size:12px;font-weight:600}
#project{color:rgba(255,255,255,.55);font-size:11px}
#beam{flex:1;min-width:0;align-self:stretch;position:relative}
#pill[data-mode=recording] #beam{flex:none;width:64px}
#field{position:absolute;inset:6px calc(-10px - 8%);z-index:-1}
:is(#face,#dot,#copy,#reply,#stop>*){animation:fade .22s ease-out both}
button{-webkit-app-region:no-drag;flex:none;display:grid;place-items:center;width:36px;height:36px;padding:0;border:0;border-radius:999px;background:rgba(255,255,255,.12);cursor:pointer;transition:background .15s,transform .15s,opacity .15s}
button:hover{background:rgba(255,255,255,.2)}
button:active{transform:scale(.92)}
button:disabled{opacity:.4;pointer-events:none}
#reply{background:#fff}
#reply svg{stroke:#18181b}
#reply:hover{background:rgba(255,255,255,.85)}
.square{width:11px;height:11px;border-radius:2px;background:#fff}
@keyframes pop{from{opacity:0;transform:translateY(6px) scale(.9)}}
@keyframes fade{from{opacity:0;transform:scale(.85)}}
@media (prefers-reduced-motion:reduce){*,*::before{animation:none!important;transition:none!important}}
</style>
<div id="stack">
<div id="caption"></div>
<div id="bubbles" aria-live="polite"></div>
<div id="pill" data-mode="reply">
<div id="face" aria-hidden="true">${VOICE_REPLY_FACE_SVG}</div>
<span id="dot"></span>
<div id="copy"><div id="title"></div><div id="project"></div></div>
<div id="beam" aria-hidden="true"><div id="field"></div></div>
<button id="reply" title=${JSON.stringify(`Reply (${replyLabel})`)} aria-label="Reply">${ICONS.mic}</button>
<button id="stop"></button>
</div>
</div>
<script>
const $=(id)=>document.getElementById(id);
const stack=$("stack"),pill=$("pill"),bubbles=$("bubbles"),stop=$("stop");
const ICONS=${JSON.stringify(ICONS)};
const LINGER_MS=30000;
let audioGeneration=0,replyEnd=Promise.resolve();
let seq=0,level=0,playing=null,chunks=[],shown=0,lingerTimer=0,leaveTimer=0,hovering=false;
const signal=(event)=>{document.title=++seq+":"+event};
new ResizeObserver(()=>signal("size:"+Math.ceil(stack.getBoundingClientRect().height))).observe(stack);
const setButton=(kind,label)=>{stop.innerHTML=ICONS[kind];stop.title=label;stop.setAttribute("aria-label",label);stop.dataset.kind=kind;stop.disabled=false};
stop.onclick=()=>{const kind=stop.dataset.kind;if(kind==="stop")stopAudio();else if(kind==="finish")signal("finish");else leave()};
$("reply").onclick=()=>signal("reply");
const enter=()=>{clearTimeout(leaveTimer);clearTimeout(lingerTimer);stack.classList.remove("leaving");requestAnimationFrame(()=>stack.classList.add("in"))};
const leave=()=>{clearTimeout(lingerTimer);stopAudio(true);stack.classList.add("leaving");leaveTimer=setTimeout(()=>signal("close"),170)};
const linger=()=>{clearTimeout(lingerTimer);if(pill.dataset.mode==="reply"&&!playing&&!hovering)lingerTimer=setTimeout(leave,LINGER_MS)};
stack.onmouseenter=()=>{hovering=true;clearTimeout(lingerTimer)};
stack.onmouseleave=()=>{hovering=false;linger()};
// Short sentences share a bubble so a reply reads as a few messages, not a list.
const split=(text)=>{const out=[];for(const part of text.match(/[^.!?]+(?:[.!?]+["')\\]]*|$)/g)||[]){const sentence=part.trim();if(!sentence)continue;const last=out.length-1;if(last>=0&&out[last].length<60&&out[last].length+sentence.length<140)out[last]+=" "+sentence;else out.push(sentence)}return out.length?out:[text]};
const reveal=(count)=>{let added=false;while(shown<Math.min(count,chunks.length)){const bubble=document.createElement("p");bubble.className="bubble";bubble.textContent=chunks[shown++];bubbles.append(bubble);added=true}
// Offsets, not scrollHeight: the pop animation's transform would count as overflow.
if(!added)return;const first=bubbles.firstElementChild,last=bubbles.lastElementChild;bubbles.toggleAttribute("data-overflow",last.offsetTop+last.offsetHeight-first.offsetTop>bubbles.clientHeight+1);bubbles.scrollTo({top:bubbles.scrollHeight,behavior:"smooth"})};
const setText=(title,text)=>{$("caption").textContent=title;bubbles.replaceChildren();bubbles.removeAttribute("data-overflow");chunks=text.trim()?split(text.trim()):[];shown=0};
const mouth=()=>[$("mouth"),$("jaw")];
function stopAudio(quiet){
  audioGeneration++;
  if(playing){const current=playing;playing=null;current.source.onended=null;try{current.source.stop()}catch{}void current.context.close();cancelAnimationFrame(current.frame);current.resolve()}
  level=0;const [lips,jaw]=mouth();if(lips){lips.setAttribute("ry",0);jaw.setAttribute("transform","")}
  reveal(chunks.length);
  if(!quiet&&pill.dataset.mode==="reply"){setButton("close","Dismiss");linger()}
}
window.play=async(base64,avatar,text,title)=>{
  stopAudio(true);enter();
  const generation=audioGeneration;
  pill.dataset.mode="reply";setText(title,text);setButton("stop","Stop reading");
  if(avatar){const image=document.createElement("img");image.src=avatar;image.alt="";$("face").replaceChildren(image)}
  const bytes=Uint8Array.from(atob(base64),(c)=>c.charCodeAt(0));
  const context=new AudioContext();
  const source=context.createBufferSource();
  try{source.buffer=await context.decodeAudioData(bytes.buffer)}catch(error){void context.close();throw error}
  if(generation!==audioGeneration){void context.close();return}
  const analyser=context.createAnalyser();
  analyser.fftSize=64;analyser.smoothingTimeConstant=.75;
  source.connect(analyser);analyser.connect(context.destination);
  let resolve;
  replyEnd=new Promise((done)=>{resolve=done});
  const current={context,source,frame:0,resolve};playing=current;
  source.onended=()=>stopAudio();
  // Each bubble appears when the voice reaches it, estimated from its share of the characters.
  const total=chunks.reduce((sum,chunk)=>sum+chunk.length,0)||1;
  let before=0;const starts=chunks.map((chunk)=>{const start=before/total;before+=chunk.length;return start});
  const data=new Uint8Array(analyser.frequencyBinCount);
  const startedAt=context.currentTime,duration=source.buffer.duration||1;
  source.start();reveal(1);
  const [lips,jaw]=mouth();
  const draw=()=>{
    if(playing!==current)return;
    analyser.getByteFrequencyData(data);
    level=(data[1]+data[2]+data[3]+data[4])/1020;
    if(lips){lips.setAttribute("ry",level*9);jaw.setAttribute("transform","translate(0 "+level*12+")")}
    const progress=(context.currentTime-startedAt)/duration+.02;
    reveal(starts.filter((start)=>start<=progress).length);
    current.frame=requestAnimationFrame(draw);
  };
  current.frame=requestAnimationFrame(draw);
};
window.stopReply=()=>{if(pill.dataset.mode==="reply")stopAudio()};
window.replyFinished=()=>replyEnd;
window.record=(title,project,keepReply)=>{
  stopAudio(true);enter();
  if(!keepReply)setText("","");
  pill.dataset.mode="recording";pill.removeAttribute("data-sending");
  $("title").textContent=title;$("project").textContent=project;
  setButton("finish","Finish");
};
window.update=(next,sending)=>{pill.toggleAttribute("data-sending",sending);stop.disabled=sending;level=sending?0:next};
window.leave=leave;
window.mountBeam=()=>window.mountVoiceBeam($("field"),()=>level);
</script>`;

class VoiceReplyError extends Schema.TaggedError<VoiceReplyError>()("VoiceReplyError", {
  cause: Schema.Defect(),
}) {
  override get message() {
    return "Couldn’t show the floating voice panel.";
  }
}

type Panel = {
  window: Electron.BrowserWindow;
  ready: Promise<unknown>;
  mode: "reply" | "recording" | undefined;
};
let panel: Panel | undefined;

const sendToWindows = (channel: string, ...args: ReadonlyArray<unknown>) => {
  for (const window of Electron.BrowserWindow.getAllWindows())
    if (!window.isDestroyed()) window.webContents.send(channel, ...args);
};

function closePanel() {
  const current = panel;
  panel = undefined;
  if (current && !current.window.isDestroyed()) current.window.destroy();
}

/** A panel that never takes focus from the app being used, in the bottom right of `area`. */
export const panelWindowOptions = (
  platform: NodeJS.Platform,
  area: Electron.Rectangle,
): Electron.BrowserWindowConstructorOptions => ({
  x: area.x + area.width - PANEL_WIDTH - MARGIN,
  y: area.y + area.height - PILL_HEIGHT - MARGIN,
  width: PANEL_WIDTH,
  height: PILL_HEIGHT,
  alwaysOnTop: true,
  backgroundColor: "#00000000",
  focusable: false,
  frame: false,
  fullscreenable: false,
  hasShadow: false,
  maximizable: false,
  minimizable: false,
  resizable: false,
  show: false,
  skipTaskbar: true,
  title: "T3 Code Voice",
  transparent: true,
  ...(platform === "darwin" ? { type: "panel" as const } : {}),
  webPreferences: {
    autoplayPolicy: "no-user-gesture-required",
    backgroundThrottling: false,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
  },
});

function createPanelWindow(platform: NodeJS.Platform) {
  const area = Electron.screen.getDisplayNearestPoint(
    Electron.screen.getCursorScreenPoint(),
  ).workArea;
  const window = new Electron.BrowserWindow(panelWindowOptions(platform, area));
  window.setAlwaysOnTop(true, "floating");
  // Transforming the app to a foreground process can activate its previous macOS Space.
  window.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true,
  });
  return window;
}

function openPanel(platform: NodeJS.Platform) {
  if (panel && !panel.window.isDestroyed()) return panel;
  const window = createPanelWindow(platform);
  const current: Panel = {
    window,
    mode: undefined,
    ready: window
      .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(panelHtml(talkLabel(platform)))}`)
      .then(() => window.webContents.executeJavaScript(VOICE_BEAM_SCRIPT))
      .then(() => window.webContents.executeJavaScript("mountBeam()")),
  };
  window.on("page-title-updated", (event, title) => {
    event.preventDefault();
    const signal = /^\d+:(.*)$/.exec(title)?.[1];
    if (signal === undefined || window.isDestroyed()) return;
    if (signal.startsWith("size:")) {
      const height = Math.max(PILL_HEIGHT, Number(signal.slice(5)) || PILL_HEIGHT);
      const bounds = window.getBounds();
      // Grows upward, so the pill stays where it was, even after being dragged.
      window.setBounds({ ...bounds, y: bounds.y + bounds.height - height, height });
    } else if (signal === "close") {
      if (panel === current) closePanel();
      else window.destroy();
    } else if (signal === "finish") sendToWindows(VOICE_RECORDING_STOP_CHANNEL);
    else if (signal === "reply") sendToWindows(VOICE_REPLY_SHORTCUT_CHANNEL);
  });
  window.on("closed", () => {
    if (panel !== current) return;
    panel = undefined;
    // Closed under a running recording, so tell the renderer to stop it.
    if (current.mode === "recording") sendToWindows(VOICE_RECORDING_STOP_CHANNEL);
  });
  panel = current;
  return current;
}

async function runInPanel(current: Panel, script: string) {
  await current.ready;
  if (current.window.isDestroyed()) return;
  await current.window.webContents.executeJavaScript(script);
  if (!current.window.isDestroyed() && !current.window.isVisible()) current.window.showInactive();
}

const fromMainWindow = Effect.fn("desktop.ipc.voiceReply.fromMainWindow")(function* (
  event: DesktopIpc.DesktopIpcInvokeEvent | undefined,
) {
  const main = yield* (yield* ElectronWindow.ElectronWindow).main;
  return (
    event !== undefined && Option.isSome(main) && main.value.webContents.id === event.sender.id
  );
});

const showInPanel = (
  platform: NodeJS.Platform,
  mode: Panel["mode"],
  script: (current: Panel) => string | undefined,
) =>
  Effect.tryPromise({
    try: async () => {
      const current = openPanel(platform);
      const code = script(current);
      if (code === undefined) return;
      current.mode = mode;
      await runInPanel(current, code);
    },
    catch: (cause) => new VoiceReplyError({ cause }),
  }).pipe(Effect.tapError(() => Effect.sync(closePanel)));

const runIfMode = (mode: Panel["mode"], script: string) => {
  const current = panel;
  if (!current || current.mode !== mode || current.window.isDestroyed()) return;
  void current.window.webContents.executeJavaScript(script).catch(() => undefined);
};

export const isAppFocused = DesktopIpc.makeIpcMethod({
  channel: IS_APP_FOCUSED_CHANNEL,
  payload: Schema.Void,
  result: Schema.Boolean,
  handler: Effect.fn("desktop.ipc.voiceReply.isAppFocused")(function* (_payload, event) {
    if (!(yield* fromMainWindow(event))) return false;
    return Electron.BrowserWindow.getFocusedWindow() !== null;
  }),
});

export const playVoiceReply = DesktopIpc.makeIpcMethod({
  channel: PLAY_VOICE_REPLY_CHANNEL,
  payload: Schema.Struct({
    audio: Schema.Uint8Array,
    avatar: VoiceReplyAvatar,
    text: Schema.String.check(Schema.isMaxLength(SPEECH_SYNTHESIS_MAX_CHARS)),
    title: Schema.String.check(Schema.isMaxLength(500)),
  }),
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.voiceReply.play")(function* (reply, event) {
    if (!(yield* fromMainWindow(event))) return;
    // A reply arriving mid-recording would talk over the microphone, so it waits for the next one.
    if (panel?.mode === "recording") return;
    const args = [
      Buffer.from(reply.audio).toString("base64"),
      reply.avatar,
      reply.text,
      reply.title,
    ].map((arg) => JSON.stringify(arg));
    let replyPanel: Panel | undefined;
    yield* showInPanel(yield* HostProcess.Platform, "reply", (current) => {
      replyPanel = current;
      return `play(${args.join(",")})`;
    });
    const current = replyPanel;
    if (!current || current.window.isDestroyed()) return;
    yield* Effect.promise(() =>
      current.window.webContents.executeJavaScript("replyFinished()").catch(() => undefined),
    );
  }),
});

const RecordingDescription = Schema.Struct({
  title: Schema.String.check(Schema.isMaxLength(500)),
  project: Schema.String.check(Schema.isMaxLength(500)),
  reply: Schema.Boolean,
});

export const showVoiceRecording = DesktopIpc.makeIpcMethod({
  channel: SHOW_VOICE_RECORDING_CHANNEL,
  payload: RecordingDescription,
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.voiceReply.showRecording")(function* (description, event) {
    if (!(yield* fromMainWindow(event))) return;
    // A hidden main window would throttle the timers that stream the recording.
    if (event) Electron.webContents.fromId(event.sender.id)?.setBackgroundThrottling(false);
    const { title, project, reply } = description;
    yield* showInPanel(
      yield* HostProcess.Platform,
      "recording",
      (current) =>
        `record(${JSON.stringify(title)},${JSON.stringify(project)},${reply && current.mode === "reply"})`,
    );
  }),
});

export const updateVoiceRecording = DesktopIpc.makeIpcMethod({
  channel: UPDATE_VOICE_RECORDING_CHANNEL,
  payload: Schema.Struct({ level: Schema.Finite, sending: Schema.Boolean }),
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.voiceReply.updateRecording")(function* (update, event) {
    if (yield* fromMainWindow(event))
      runIfMode("recording", `update(${update.level},${update.sending})`);
  }),
});

export const hideVoiceRecording = DesktopIpc.makeIpcMethod({
  channel: HIDE_VOICE_RECORDING_CHANNEL,
  payload: Schema.Void,
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.voiceReply.hideRecording")(function* (_payload, event) {
    if (!(yield* fromMainWindow(event))) return;
    runIfMode("recording", "leave()");
    if (panel?.mode === "recording") panel.mode = undefined;
    if (event) Electron.webContents.fromId(event.sender.id)?.setBackgroundThrottling(true);
  }),
});

export const stopVoiceReply = DesktopIpc.makeIpcMethod({
  channel: STOP_VOICE_REPLY_CHANNEL,
  payload: Schema.Void,
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.voiceReply.stop")(function* (_payload, event) {
    if (!(yield* fromMainWindow(event))) return;
    const current = panel;
    if (current?.mode !== "reply") return;
    yield* Effect.promise(() => current.ready.catch(() => undefined));
    if (panel === current) runIfMode("reply", "stopReply()");
  }),
});

// The talk chord answers the reply on screen; with none, it starts a new request.
const talk = () =>
  sendToWindows(
    panel?.mode === "reply" ? VOICE_REPLY_SHORTCUT_CHANNEL : VOICE_ASSISTANT_SHORTCUT_CHANNEL,
  );
const newRequest = () => sendToWindows(VOICE_ASSISTANT_SHORTCUT_CHANNEL);

let tray: Electron.Tray | undefined;

function createTray(platform: NodeJS.Platform, revealApp: () => void) {
  const icon = Electron.nativeImage.createEmpty();
  TRAY_ICON.forEach((dataURL, index) =>
    icon.addRepresentation({ scaleFactor: index + 1, dataURL }),
  );
  icon.setTemplateImage(true);
  tray = new Electron.Tray(icon);
  tray.setToolTip("T3 Code voice");
  tray.setContextMenu(
    Electron.Menu.buildFromTemplate([
      {
        label: "Talk to T3 Code",
        accelerator: talkAccelerator(platform),
        registerAccelerator: false,
        click: talk,
      },
      {
        label: "New Voice Request",
        accelerator: newRequestAccelerator(platform),
        registerAccelerator: false,
        click: newRequest,
      },
      { type: "separator" },
      { label: "Open T3 Code", click: revealApp },
      { label: "Quit T3 Code", click: () => Electron.app.quit() },
    ]),
  );
}

/**
 * System-wide voice chords and a menu bar item that forward to the app, so a request or a reply
 * can start from any app. The main window hides on close on macOS, so its renderer stays to record.
 */
export const installVoiceShortcuts = Effect.fn("desktop.ipc.installVoiceShortcuts")(function* () {
  const app = yield* ElectronApp.ElectronApp;
  yield* app.on("browser-window-focus", () => sendToWindows(APP_FOCUS_CHANGED_CHANNEL, true));
  yield* app.on("browser-window-blur", () => sendToWindows(APP_FOCUS_CHANGED_CHANNEL, false));
  const desktopWindow = yield* DesktopWindow.DesktopWindow;
  const platform = yield* HostProcess.Platform;
  const runFork = Effect.runForkWith(yield* Effect.context<never>());
  const chords = [
    [talkAccelerator(platform), talk],
    [newRequestAccelerator(platform), newRequest],
  ] as const;
  for (const [accelerator, press] of chords) {
    if (!Electron.globalShortcut.register(accelerator, press))
      yield* Effect.logWarning(`Another app holds the voice shortcut ${accelerator}`);
  }
  if (platform === "darwin")
    createTray(platform, () => void runFork(desktopWindow.revealOrCreateMain));
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      for (const [accelerator] of chords) Electron.globalShortcut.unregister(accelerator);
      tray?.destroy();
      tray = undefined;
      closePanel();
    }),
  );
});
