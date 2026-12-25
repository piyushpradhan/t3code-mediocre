import { isBotThread } from "@t3tools/contracts/threadTags";
import { DEFAULT_TEXT_GENERATION_MODEL_BY_PROVIDER } from "@t3tools/contracts/model";
import { isProviderAvailable, isProviderTextGenerationCapable } from "@t3tools/contracts/server";
import { type ServerSettingsError } from "@t3tools/contracts/settings";
import { isSecretReference } from "@t3tools/contracts/settingsSecretValue";
import {
  type EnvironmentSpeechSynthesisRequest,
  SPEECH_SYNTHESIS_MAX_CHARS,
  type SpokenReplyRequest,
  SpokenReplyError,
} from "@t3tools/contracts/speech";
import * as SecretResolver from "@t3tools/secret-provider-core/server/SecretResolver";
import { fallbackTextGenerationModelSelection } from "@t3tools/shared/serverSettings";
import { speakableText } from "@t3tools/shared/speech";
import { exhaustedUsageWindow } from "@t3tools/shared/usageLimits";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import type * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import { requireSettingsSecret } from "../secrets/settingsSecretValue.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import { spokenReplyPrompt, spokenReplyText } from "./spokenReply.ts";

type Reason = SpokenReplyError["reason"];
const fail = (reason: Reason) => new SpokenReplyError({ reason });
const RUN_BRIEF_MAX_CHARS = 240;

export class SpeechSynthesis extends Context.Service<
  SpeechSynthesis,
  {
    /** What a run's reply says out loud: its last assistant message, briefed when long. */
    readonly replyText: (
      request: typeof SpokenReplyRequest.Type,
    ) => Effect.Effect<string, ServerSettingsError | Orchestrator.OrchestratorV2Error>;
    /** Audio of the text, or of a run's last assistant message, from the configured speech server. */
    readonly speak: (
      request: typeof EnvironmentSpeechSynthesisRequest.Type,
    ) => Effect.Effect<
      Uint8Array,
      SpokenReplyError | ServerSettingsError | Orchestrator.OrchestratorV2Error
    >;
  }
>()("t3/speech/SpeechSynthesis") {}

export const layer = Layer.effect(
  SpeechSynthesis,
  Effect.gen(function* () {
    const settings = yield* ServerSettings.ServerSettingsService;
    const resolver = yield* SecretResolver.SecretResolver;
    const threads = yield* ThreadManagementService.ThreadManagementService;
    const http = yield* HttpClient.HttpClient;
    const textGeneration = yield* TextGeneration.TextGeneration;
    const fileSystem = yield* FileSystem.FileSystem;
    const providers = yield* ProviderRegistry.ProviderRegistry;

    const replyGist = Effect.fn("SpeechSynthesis.replyGist")(function* (
      reply: string,
      request: string,
    ) {
      const prose = speakableText(reply, Number.MAX_SAFE_INTEGER);
      if (prose.length <= RUN_BRIEF_MAX_CHARS) return spokenReplyText(prose);
      const opening = speakableText(reply, RUN_BRIEF_MAX_CHARS);
      const current = yield* settings.getSettings;
      const snapshots = yield* providers.getProviders;
      const now = DateTime.toEpochMillis(yield* DateTime.now);
      const modelSelection = fallbackTextGenerationModelSelection(
        current.providerInstances,
        (instanceId, driver, model) =>
          snapshots.some(
            (provider) =>
              provider.instanceId === instanceId &&
              provider.enabled &&
              provider.installed &&
              provider.status !== "error" &&
              provider.auth.status !== "unauthenticated" &&
              isProviderAvailable(provider) &&
              isProviderTextGenerationCapable(provider) &&
              !exhaustedUsageWindow(provider, now, model) &&
              DEFAULT_TEXT_GENERATION_MODEL_BY_PROVIDER[driver] === model &&
              provider.models.some(
                (candidate) =>
                  candidate.slug === model && candidate.supportsTextGeneration !== false,
              ),
          ),
      );
      if (!modelSelection) return spokenReplyText(opening);
      // Providers run in a working directory; a summary must not read a checkout.
      const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-spoken-reply-" });
      const generated = yield* textGeneration.generateTranscriptionPostProcessing({
        cwd,
        prompt: spokenReplyPrompt(reply, request),
        modelSelection,
      });
      return spokenReplyText(generated.transcription) || spokenReplyText(opening);
    }, Effect.scoped);

    const replyText = Effect.fn("SpeechSynthesis.replyText")(function* (
      request: typeof SpokenReplyRequest.Type,
    ) {
      const { messages } = yield* threads.getThreadRecords(request.threadId, ["messages"], {
        messageRoles: ["assistant", "user"],
        messageRunIds: [request.runId],
      });
      // A Bot speaks for work it routes, so the threads it starts or messages stay quiet.
      const asked = messages.findLast((message) => message.role === "user");
      if (asked?.createdBy === "agent" && asked.senderThreadId !== undefined) {
        const sender = yield* threads.getThreadShell(asked.senderThreadId);
        if (sender !== null && isBotThread(sender)) return "";
      }
      const reply =
        messages.findLast(
          (message) =>
            message.role === "assistant" && !message.workflowScript && message.text.trim(),
        )?.text ?? "";
      const text = yield* replyGist(reply, asked?.text ?? "").pipe(
        Effect.orElseSucceed(() => spokenReplyText(speakableText(reply, RUN_BRIEF_MAX_CHARS))),
      );
      // Clients speak this text back, so it must fit a synthesis request.
      return text.slice(0, SPEECH_SYNTHESIS_MAX_CHARS);
    });

    const speak = Effect.fn("SpeechSynthesis.speak")(
      function* (request: typeof EnvironmentSpeechSynthesisRequest.Type) {
        const { speechSynthesis, cloudSpeechCredentials } = yield* settings.getSettings;
        const baseUrl = speechSynthesis.baseUrl.trim().replace(/\/+$/, "");
        if (!baseUrl) return yield* fail("not-configured");
        if (!/^https?:\/\//i.test(baseUrl) || !URL.canParse(baseUrl))
          return yield* fail("unavailable");
        const input = "text" in request ? spokenReplyText(request.text) : yield* replyText(request);
        if (!input) return yield* fail("nothing-to-say");
        const source = cloudSpeechCredentials.synthesis;
        // A vault that locked since the last reply must not authorize sending this one.
        if (isSecretReference(source)) yield* resolver.invalidate([source]);
        const key = source
          ? yield* requireSettingsSecret(resolver, source).pipe(
              Effect.mapError(() => fail("unreadable-key")),
            )
          : "";
        const model = speechSynthesis.model.trim();
        const voice = speechSynthesis.voice.trim();
        const response = yield* http
          .execute(
            HttpClientRequest.post(`${baseUrl}/audio/speech`).pipe(
              key ? HttpClientRequest.bearerToken(Redacted.make(key)) : (plain) => plain,
              HttpClientRequest.bodyJsonUnsafe({
                input,
                response_format: "mp3",
                ...(model ? { model } : {}),
                ...(voice ? { voice } : {}),
              }),
            ),
          )
          .pipe(
            // Reply text and the key never follow a redirect to another host.
            Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
            Effect.provideService(HttpClient.TracerPropagationEnabled, false),
            Effect.mapError(() => fail("unavailable")),
          );
        if (response.status < 200 || response.status >= 300)
          return yield* fail(
            response.status === 401 || response.status === 403 ? "rejected-key" : "unavailable",
          );
        const audio = yield* response.arrayBuffer.pipe(Effect.mapError(() => fail("unavailable")));
        if (audio.byteLength === 0) return yield* fail("unavailable");
        return new Uint8Array(audio);
      },
      Effect.timeoutOrElse({
        duration: "1 minute",
        orElse: () => Effect.fail(fail("unavailable")),
      }),
    );
    return SpeechSynthesis.of({ replyText, speak });
  }),
);
