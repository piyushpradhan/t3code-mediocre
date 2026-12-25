import type {
  OrchestrationV2AppThread,
  OrchestrationV2Run,
} from "@t3tools/contracts/orchestrationV2";

export function hasReviewedRun<R extends Pick<OrchestrationV2Run, "status" | "completedAt">>(
  thread: Pick<OrchestrationV2AppThread, "lastVisitedAt">,
  run: R | undefined,
): run is R {
  return (
    run !== undefined &&
    (run.status === "completed" || run.status === "failed") &&
    run.completedAt !== null &&
    thread.lastVisitedAt !== null &&
    thread.lastVisitedAt.epochMilliseconds >= run.completedAt.epochMilliseconds
  );
}
