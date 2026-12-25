import { RegistryContext } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  BOT_AVATAR_TAG_PREFIX,
  BOT_THREAD_TAG,
  botAvatarSeed,
} from "@t3tools/contracts/threadTags";
import { type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type ScopedThreadRef } from "@t3tools/contracts/environment";
import { type ProjectIconColor } from "@t3tools/contracts/project";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages, msg, part, plural } from "gt-react";
import { ChevronDownIcon, PlusIcon, SlidersHorizontalIcon } from "lucide-react";
import { useContext, useState } from "react";
import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useScratchProject } from "~/hooks/useScratchProject";
import { cn, newMessageId, newThreadId } from "~/lib/utils";
import { PROJECT_ICON_COLORS } from "~/projectIconColors";
import { resolveProjectDefaultProviderModelSelection } from "~/providerInstances";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { environmentServerConfigsAtom } from "~/state/server";
import { threadEnvironment } from "~/state/threads";
import { buildThreadRouteParams } from "~/threadRoutes";
import { Button } from "../ui/button";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import {
  Dialog,
  DialogClose,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "../ui/sidebar";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";
import { ThreadHoverCardTrigger } from "../ThreadHoverCard";
import { useUiStateStore } from "../../uiStateStore";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { BotAvatar } from "./BotAvatar";
import { BotCard, BotPresenceBadge } from "./BotCard";
import { FACES, pixelFaceSeed, randomPixelFace } from "./botFaces";
import { BOT_STARTERS, botJobMessage, type BotStarter } from "./botStarters";
import {
  type BotPresence,
  lastActivityOf,
  moodOf,
  threadKeyOf,
  threadPresence,
  urgentPresence,
} from "./bots.logic";

const BOTS_EXPANDED_KEY = "t3code:sidebar-bots-expanded:v1";
const BOT_CREW_COLLAPSED_KEY = "t3code:sidebar-bot-crew-collapsed:v1";
const HIDDEN_BOTS_KEY = "t3code:sidebar-hidden-bots:v1";
const BOTS_LAYOUT_KEY = "t3code:sidebar-bots-layout:v1";
const BOT_TILE_NAMES_KEY = "t3code:sidebar-bot-tile-names:v1";
const BOT_NAME_MAX_LENGTH = 80;
const BOT_JOB_MAX_LENGTH = 2000;

type Thread = EnvironmentThreadShell;

const BotKeys = Schema.Array(Schema.String);
const BotsLayout = Schema.Literals(["list", "tiles"]);

/** Bots hidden from the sidebar on this device, by key. Their threads go back to Chats. */
export const useHiddenBots = () => useLocalStorage(HIDDEN_BOTS_KEY, [], BotKeys);

/** Standing conversations that route work to other threads; see BotReportReactor on the server. */
export function SidebarBots({
  bots,
  crews,
  routeThreadRef,
}: {
  readonly bots: ReadonlyArray<Thread>;
  /** The open threads each Bot routed work to, by the Bot's key. */
  readonly crews: ReadonlyMap<string, ReadonlyArray<Thread>>;
  readonly routeThreadRef: ScopedThreadRef | null;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const [expanded, setExpanded] = useLocalStorage(BOTS_EXPANDED_KEY, true, Schema.Boolean);
  const [collapsedCrews, setCollapsedCrews] = useLocalStorage(BOT_CREW_COLLAPSED_KEY, [], BotKeys);
  const [hidden, setHidden] = useHiddenBots();
  const [layout, setLayout] = useLocalStorage(BOTS_LAYOUT_KEY, "list", BotsLayout);
  const [tileNames, setTileNames] = useLocalStorage(BOT_TILE_NAMES_KEY, true, Schema.Boolean);
  const shown = bots.filter((bot) => !hidden.includes(threadKeyOf(bot)));
  const [creating, setCreating] = useState(false);
  const localVisits = useUiStateStore((state) => state.threadLastVisitedAtById);
  // oxlint-disable-next-line react/purity -- Faces doze after half a day idle; a minute-old clock is fine for that.
  const now = Date.now();
  const newBotLabel = gt`New bot`;
  const routeKey = routeThreadRef === null ? null : scopedThreadKey(routeThreadRef);
  const presenceOf = (thread: Thread) =>
    threadPresence(
      thread,
      resolveThreadLastVisitedAt(thread.lastVisitedAt, localVisits[threadKeyOf(thread)]),
    );
  const open = (thread: Thread) =>
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.id)),
    });
  const toggleCrew = (key: string) =>
    setCollapsedCrews(
      collapsedCrews.includes(key)
        ? collapsedCrews.filter((collapsed) => collapsed !== key)
        : [...collapsedCrews, key],
    );
  const viewOf = (bot: Thread) => {
    const key = threadKeyOf(bot);
    const crew = crews.get(key) ?? [];
    const own = presenceOf(bot);
    const presence = urgentPresence([own, ...crew.map(presenceOf)]);
    const running = crew.filter((thread) => presenceOf(thread) === "working").length;
    const status =
      presence === "attention"
        ? gt`Needs your answer`
        : running > 0
          ? gt`${plural({ running }, { one: part`${{ running }} thread running`, other: part`${{ running }} threads running` })}`
          : own === "working"
            ? gt`Working`
            : null;
    return { key, crew, presence, status };
  };
  const avatarOf = (bot: Thread, presence: BotPresence, className: string) => (
    <span className="relative shrink-0">
      <BotAvatar
        seed={botAvatarSeed(bot)}
        mood={moodOf(presence, lastActivityOf(bot), now)}
        className={className}
      />
      <span className="absolute -end-1 -bottom-0.5 flex">
        <BotPresenceBadge presence={presence} />
      </span>
    </span>
  );
  return (
    <div className="mb-1">
      <div className="flex items-center pe-2">
        <CollapsibleSectionHeader
          expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          accessory={
            bots.length > 0 ? (
              <span className="font-normal tabular-nums">
                {shown.length === bots.length ? bots.length : `${shown.length}/${bots.length}`}
              </span>
            ) : undefined
          }
        >
          <T>Bots</T>
        </CollapsibleSectionHeader>
        {bots.length > 0 ? (
          <BotsViewMenu
            bots={bots}
            hidden={hidden}
            onHiddenChange={setHidden}
            layout={layout}
            onLayoutChange={setLayout}
            tileNames={tileNames}
            onTileNamesChange={setTileNames}
          />
        ) : null}
        <SharedTooltipTrigger
          label={newBotLabel}
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={newBotLabel}
              aria-haspopup="dialog"
              onClick={() => setCreating(true)}
            />
          }
        >
          <PlusIcon aria-hidden />
        </SharedTooltipTrigger>
      </div>
      {expanded && layout === "list" && shown.length > 0 ? (
        <SidebarMenu>
          {shown.map((bot) => {
            const { key, crew, presence, status } = viewOf(bot);
            const showsCrew = crew.length > 0 && !collapsedCrews.includes(key);
            return (
              <SidebarMenuItem key={key}>
                <div className="flex min-w-0 items-center">
                  <ThreadHoverCardTrigger
                    card={<BotCard bot={bot} crew={crew} presenceOf={presenceOf} />}
                    render={
                      <SidebarMenuButton
                        isActive={routeKey === key}
                        size={status === null ? "default" : "lg"}
                        className="min-w-0 flex-1"
                        onClick={() => open(bot)}
                      />
                    }
                  >
                    {avatarOf(bot, presence, "size-6")}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate" dir="auto">
                        {bot.title}
                      </span>
                      {status === null ? null : (
                        <span
                          className={cn(
                            "block truncate text-xs",
                            presence === "attention"
                              ? "text-warning-foreground"
                              : "text-success-foreground",
                          )}
                        >
                          {status}
                        </span>
                      )}
                    </span>
                  </ThreadHoverCardTrigger>
                  {crew.length > 0 ? (
                    <button
                      type="button"
                      aria-expanded={showsCrew}
                      aria-label={gt`Threads ${{ name: bot.title }} is running`}
                      onClick={() => toggleCrew(key)}
                      className="me-2 flex h-4 shrink-0 cursor-pointer items-center gap-0.5 rounded-full bg-sidebar-control-surface px-1.5 text-2xs text-sidebar-muted-foreground tabular-nums outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                    >
                      {crew.length}
                      <ChevronDownIcon
                        className={cn("size-2.5 transition-transform", !showsCrew && "-rotate-90")}
                      />
                    </button>
                  ) : null}
                </div>
                {showsCrew ? (
                  <SidebarMenuSub>
                    {crew.map((thread) => (
                      <SidebarMenuSubItem key={threadKeyOf(thread)}>
                        <SidebarMenuSubButton
                          render={<button type="button" />}
                          isActive={routeKey === threadKeyOf(thread)}
                          onClick={() => open(thread)}
                        >
                          <span className="min-w-0 flex-1 truncate" dir="auto">
                            {thread.title}
                          </span>
                          <BotPresenceBadge presence={presenceOf(thread)} />
                        </SidebarMenuSubButton>
                      </SidebarMenuSubItem>
                    ))}
                  </SidebarMenuSub>
                ) : null}
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      ) : null}
      {expanded && layout === "tiles" && shown.length > 0 ? (
        <>
          <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(3rem,1fr))] gap-1 px-2 pb-1">
            {shown.map((bot) => {
              const { key, crew, presence, status } = viewOf(bot);
              return (
                <li key={key} className="min-w-0">
                  <ThreadHoverCardTrigger
                    card={<BotCard bot={bot} crew={crew} presenceOf={presenceOf} />}
                    render={
                      <button
                        type="button"
                        aria-label={status === null ? bot.title : `${bot.title}, ${status}`}
                        aria-current={routeKey === key ? "page" : undefined}
                        onClick={() => open(bot)}
                        className={cn(
                          "flex w-full min-w-0 cursor-pointer flex-col items-center gap-1 rounded-lg px-1 py-1.5 outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                          routeKey === key && "bg-sidebar-row-selected",
                        )}
                      />
                    }
                  >
                    {avatarOf(bot, presence, "size-8")}
                    {tileNames ? (
                      <span
                        className="w-full truncate text-center text-2xs text-sidebar-muted-foreground"
                        dir="auto"
                      >
                        {bot.title}
                      </span>
                    ) : null}
                  </ThreadHoverCardTrigger>
                </li>
              );
            })}
          </ul>
          {shown.some((bot) => (crews.get(threadKeyOf(bot))?.length ?? 0) > 0) ? (
            <SidebarMenu>
              {shown.flatMap((bot) =>
                (crews.get(threadKeyOf(bot)) ?? []).map((thread) => (
                  <SidebarMenuItem key={threadKeyOf(thread)}>
                    <SidebarMenuButton
                      size="sm"
                      isActive={routeKey === threadKeyOf(thread)}
                      onClick={() => open(thread)}
                    >
                      <BotAvatar seed={botAvatarSeed(bot)} className="size-4" />
                      <span className="min-w-0 flex-1 truncate" dir="auto">
                        <span className="sr-only">{bot.title}: </span>
                        {thread.title}
                      </span>
                      <BotPresenceBadge presence={presenceOf(thread)} />
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )),
              )}
            </SidebarMenu>
          ) : null}
        </>
      ) : null}
      <NewBotDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}

function BotsViewMenu(props: {
  readonly bots: ReadonlyArray<Thread>;
  readonly hidden: ReadonlyArray<string>;
  readonly onHiddenChange: (hidden: ReadonlyArray<string>) => void;
  readonly layout: "list" | "tiles";
  readonly onLayoutChange: (layout: "list" | "tiles") => void;
  readonly tileNames: boolean;
  readonly onTileNamesChange: (tileNames: boolean) => void;
}) {
  const gt = useGT();
  const label = gt`Bot view options`;
  const botKeys = new Set(props.bots.map(threadKeyOf));
  // Keys of deleted Bots drop out on the next change.
  const setShown = (key: string, shown: boolean) =>
    props.onHiddenChange(
      shown
        ? props.hidden.filter((hidden) => hidden !== key)
        : [...props.hidden.filter((hidden) => botKeys.has(hidden)), key],
    );
  return (
    <Menu>
      <SharedTooltipTrigger
        label={label}
        render={
          <MenuTrigger
            render={<Button size="icon-xs" variant="ghost-muted" aria-label={label} />}
          />
        }
      >
        <SlidersHorizontalIcon aria-hidden />
      </SharedTooltipTrigger>
      <MenuPopup align="end" className="max-h-96">
        <MenuGroup>
          <MenuGroupLabel>
            <T>Layout</T>
          </MenuGroupLabel>
          <MenuRadioGroup
            value={props.layout}
            onValueChange={(value) => props.onLayoutChange(value === "tiles" ? "tiles" : "list")}
          >
            <MenuRadioItem value="list">
              <T>List</T>
            </MenuRadioItem>
            <MenuRadioItem value="tiles">
              <T>Tiles</T>
            </MenuRadioItem>
          </MenuRadioGroup>
          {props.layout === "tiles" ? (
            <MenuCheckboxItem
              checked={props.tileNames}
              closeOnClick={false}
              onCheckedChange={props.onTileNamesChange}
            >
              <T>Show names</T>
            </MenuCheckboxItem>
          ) : null}
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel>
            <T>Show in sidebar</T>
          </MenuGroupLabel>
          {props.bots.map((bot) => {
            const key = threadKeyOf(bot);
            return (
              <MenuCheckboxItem
                key={key}
                checked={!props.hidden.includes(key)}
                closeOnClick={false}
                onCheckedChange={(checked) => setShown(key, checked)}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <BotAvatar seed={botAvatarSeed(bot)} className="size-4" />
                  <span className="min-w-0 truncate" dir="auto">
                    {bot.title}
                  </span>
                </span>
              </MenuCheckboxItem>
            );
          })}
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}

function NewBotDialog({
  open,
  onOpenChange,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-md">
        <NewBotForm onCreated={() => onOpenChange(false)} />
      </DialogPopup>
    </Dialog>
  );
}

// The popup unmounts when closed, so each open starts empty.
function NewBotForm({ onCreated }: { readonly onCreated: () => void }) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const registry = useContext(RegistryContext);
  const { openScratchProject, scratchEnvironmentId } = useScratchProject();
  const environmentId = scratchEnvironmentId(usePrimaryEnvironmentId());
  const [name, setName] = useState("");
  const [job, setJob] = useState("");
  const [face, setFace] = useState(randomPixelFace);
  const [starterId, setStarterId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const trimmed = name.trim();
  const canSave = !saving && environmentId !== null && trimmed.length > 0;

  const startFrom = (starter: BotStarter | null) => {
    setStarterId(starter?.id ?? null);
    setName(starter?.name ?? "");
    setJob(starter?.job ?? "");
    if (starter !== null) setFace({ face: starter.face, color: starter.color });
  };

  const createBot = async (environmentId: EnvironmentId) => {
    const project = await openScratchProject(environmentId, m(msg("Could not create the bot")));
    if (project === null) return null;
    const config = registry.get(environmentServerConfigsAtom).get(environmentId);
    const settings = config?.settings ?? DEFAULT_SERVER_SETTINGS;
    const { defaultModelSelection, defaultRuntimeMode } = resolveProjectSettings(
      settings,
      project.id,
      project,
    ).settings;
    const modelSelection =
      defaultModelSelection ??
      resolveProjectDefaultProviderModelSelection(config?.providers ?? [], settings, project.id);
    if (modelSelection === null) throw new Error(gt`Turn on a provider to create a bot.`);
    const threadId = newThreadId();
    const created = await runAtomCommand(registry, threadEnvironment.create, {
      environmentId,
      input: {
        threadId,
        projectId: project.id,
        title: trimmed,
        modelSelection,
        runtimeMode: defaultRuntimeMode,
        interactionMode: "default",
        branch: null,
        worktreePath: null,
      },
    });
    if (created._tag === "Failure") throw squashAtomCommandFailure(created);
    // Tagged before the job goes out, so its first turn already runs as a Bot.
    for (const tag of [BOT_THREAD_TAG, `${BOT_AVATAR_TAG_PREFIX}${pixelFaceSeed(face)}`]) {
      const tagged = await runAtomCommand(registry, threadEnvironment.setTag, {
        environmentId,
        input: { threadId, tag, tagged: true },
      });
      if (tagged._tag === "Failure") throw squashAtomCommandFailure(tagged);
    }
    if (job.trim().length > 0) {
      const started = await runAtomCommand(registry, threadEnvironment.startTurn, {
        environmentId,
        input: {
          threadId,
          message: {
            messageId: newMessageId(),
            role: "user",
            text: botJobMessage(job),
            attachments: [],
          },
          modelSelection,
          runtimeMode: defaultRuntimeMode,
          interactionMode: "default",
        },
      });
      if (started._tag === "Failure") throw squashAtomCommandFailure(started);
    }
    return scopeThreadRef(environmentId, threadId);
  };

  const save = () => {
    if (!canSave || environmentId === null) return;
    setSaving(true);
    void createBot(environmentId)
      .then(async (ref) => {
        if (ref === null) return;
        onCreated();
        await navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
      })
      .catch((error: unknown) =>
        toastManager.add({
          type: "error",
          title: gt`Could not create the bot`,
          description: thrownErrorMessage(error, m) ?? gt`An error occurred.`,
        }),
      )
      .finally(() => setSaving(false));
  };

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <DialogHeader>
        <DialogTitle>
          <T>New bot</T>
        </DialogTitle>
      </DialogHeader>
      <DialogPanel>
        <div className="grid gap-4">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={gt`Start from`}>
            <Button
              type="button"
              size="xs"
              variant={starterId === null ? "secondary" : "outline"}
              aria-pressed={starterId === null}
              onClick={() => startFrom(null)}
              disabled={saving}
            >
              <T>Blank</T>
            </Button>
            {BOT_STARTERS.map((starter) => (
              <Button
                key={starter.id}
                type="button"
                size="xs"
                variant={starterId === starter.id ? "secondary" : "outline"}
                aria-pressed={starterId === starter.id}
                onClick={() => startFrom(starter)}
                disabled={saving}
              >
                <BotAvatar
                  seed={pixelFaceSeed({ face: starter.face, color: starter.color })}
                  className="size-4"
                />
                {m(starter.label)}
              </Button>
            ))}
          </div>
          <div className="flex items-end gap-3">
            <BotAvatar seed={pixelFaceSeed(face)} mood="awake" className="size-12" />
            <div className="grid min-w-0 flex-1 gap-1.5">
              <Label htmlFor="bot-name">
                <T>Name</T>
              </Label>
              <Input
                id="bot-name"
                dir="auto"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={gt`Scout`}
                maxLength={BOT_NAME_MAX_LENGTH}
                disabled={saving}
                autoFocus
              />
            </div>
          </div>
          <FacePicker face={face} onChange={setFace} disabled={saving} />
          <div className="grid gap-1.5">
            <Label htmlFor="bot-job">
              <T>Job</T>
            </Label>
            <Textarea
              id="bot-job"
              dir="auto"
              value={job}
              onChange={(event) => setJob(event.target.value)}
              placeholder={gt`Optional. What it owns, and anything it should do on a schedule.`}
              maxLength={BOT_JOB_MAX_LENGTH}
              disabled={saving}
              rows={3}
            />
            <p className="text-sm text-muted-foreground">
              {environmentId === null ? (
                <T>Connect an environment that allows No project threads to create a bot.</T>
              ) : (
                <T>
                  Tell it what you need. It finds the thread that fits and continues it, or starts a
                  new one, then reports back here.
                </T>
              )}
            </p>
          </div>
        </div>
      </DialogPanel>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>
          <T>Cancel</T>
        </DialogClose>
        <Button type="submit" disabled={!canSave}>
          {saving ? gt`Creating…` : gt`Create`}
        </Button>
      </DialogFooter>
    </form>
  );
}

function FacePicker({
  face,
  onChange,
  disabled,
}: {
  readonly face: { readonly face: string; readonly color: ProjectIconColor };
  readonly onChange: (face: { readonly face: string; readonly color: ProjectIconColor }) => void;
  readonly disabled: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  return (
    <div className="grid gap-2">
      <div className="grid grid-cols-9 gap-1" role="group" aria-label={gt`Face`}>
        {FACES.map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-label={m(entry.label)}
            aria-pressed={face.face === entry.id}
            disabled={disabled}
            onClick={() => onChange({ ...face, face: entry.id })}
            className={cn(
              "flex aspect-square cursor-pointer items-center justify-center rounded-md outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              face.face === entry.id && "bg-accent ring-1 ring-foreground/30",
            )}
          >
            <BotAvatar
              seed={pixelFaceSeed({ face: entry.id, color: face.color })}
              className="size-6"
            />
          </button>
        ))}
      </div>
      <div className="flex flex-wrap" role="group" aria-label={gt`Face color`}>
        {PROJECT_ICON_COLORS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-label={m(option.label)}
            aria-pressed={face.color === option.value}
            disabled={disabled}
            className="flex size-6 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            onClick={() => onChange({ ...face, color: option.value })}
          >
            <span
              className={cn(
                "size-3.5 rounded-full",
                option.swatchClassName,
                face.color === option.value &&
                  "ring-2 ring-foreground/80 ring-offset-2 ring-offset-popover",
              )}
            />
          </button>
        ))}
      </div>
    </div>
  );
}
