import { RegistryContext } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  BOT_THREAD_TAG,
  botAvatarSeed,
  DEFAULT_SERVER_SETTINGS,
  type EnvironmentId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages, msg } from "gt-react";
import { PlusIcon } from "lucide-react";
import { useContext, useState } from "react";
import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useScratchProject } from "~/hooks/useScratchProject";
import { newThreadId } from "~/lib/utils";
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
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import { BotAvatar } from "./BotAvatar";

const BOTS_EXPANDED_KEY = "t3code:sidebar-bots-expanded:v1";
const BOT_NAME_MAX_LENGTH = 80;

/** Standing conversations that route work to other threads; see BotReportReactor on the server. */
export function SidebarBots({
  bots,
  routeThreadRef,
}: {
  readonly bots: ReadonlyArray<EnvironmentThreadShell>;
  readonly routeThreadRef: ScopedThreadRef | null;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const [expanded, setExpanded] = useLocalStorage(BOTS_EXPANDED_KEY, true, Schema.Boolean);
  const [creating, setCreating] = useState(false);
  const newBotLabel = gt`New bot`;
  const routeKey = routeThreadRef === null ? null : scopedThreadKey(routeThreadRef);
  return (
    <div className="mb-1">
      <div className="flex items-center pe-2">
        <CollapsibleSectionHeader
          expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          accessory={
            bots.length > 0 ? (
              <span className="font-normal tabular-nums">{bots.length}</span>
            ) : undefined
          }
        >
          <T>Bots</T>
        </CollapsibleSectionHeader>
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
      {expanded && bots.length > 0 ? (
        <SidebarMenu>
          {bots.map((bot) => {
            const ref = scopeThreadRef(bot.environmentId, bot.id);
            return (
              <SidebarMenuItem key={scopedThreadKey(ref)}>
                <SidebarMenuButton
                  isActive={routeKey === scopedThreadKey(ref)}
                  onClick={() =>
                    void navigate({
                      to: "/$environmentId/$threadId",
                      params: buildThreadRouteParams(ref),
                    })
                  }
                >
                  <BotAvatar seed={botAvatarSeed(bot)} />
                  <span className="min-w-0 flex-1 truncate">{bot.title}</span>
                  {bot.runtime?.activeRunId == null ? null : (
                    <Spinner size="sm" className="shrink-0" />
                  )}
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      ) : null}
      <NewBotDialog open={creating} onOpenChange={setCreating} />
    </div>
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
  const [saving, setSaving] = useState(false);
  const trimmed = name.trim();
  const canSave = !saving && environmentId !== null && trimmed.length > 0;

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
    const tagged = await runAtomCommand(registry, threadEnvironment.setTag, {
      environmentId,
      input: { threadId, tag: BOT_THREAD_TAG, tagged: true },
    });
    if (tagged._tag === "Failure") throw squashAtomCommandFailure(tagged);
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
        <div className="grid gap-1.5">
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
