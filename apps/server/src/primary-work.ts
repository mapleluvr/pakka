import type { PrimaryWork } from "@pakka/agent";
import {
	matchesPrimaryWorkPage,
	PRIMARY_WORK_PAGE_SIZE,
	type PrimaryWorkInspection,
	type PrimaryWorkRead,
} from "@pakka/protocol/webui";

/** Only the selected input's position is public. Bound each independent tail before mapping. */
export function inspectPrimaryWork(
	query: PrimaryWorkRead,
	entryId: string,
	work: PrimaryWork,
): PrimaryWorkInspection {
	const { cursor } = query;
	const { workId, revision, eligibility, unresolved } = work;
	const attemptCount = work.attempts.length,
		groupCount = work.toolGroups.length;
	if (
		cursor &&
		(cursor.workId !== workId ||
			cursor.revision !== revision ||
			!matchesPrimaryWorkPage(cursor, attemptCount, groupCount))
	)
		return { status: "stale" };
	const endAttempt = cursor?.beforeAttempt ?? attemptCount,
		endGroup = cursor?.beforeGroup ?? groupCount;
	const beforeAttempt = Math.max(0, endAttempt - PRIMARY_WORK_PAGE_SIZE),
		beforeGroup = Math.max(0, endGroup - PRIMARY_WORK_PAGE_SIZE);
	return {
		status: "found",
		workId,
		revision,
		entryId,
		unresolved,
		eligibility: { status: eligibility.status, reason: eligibility.reason },
		attemptCount,
		groupCount,
		attempts: work.attempts.slice(beforeAttempt, endAttempt).map((a, i) => ({
			position: beforeAttempt + i + 1,
			attemptId: a.attemptId,
			retryOf: a.retryOf,
			status: a.status,
			reason: a.reason,
			inputTokens: a.inputTokens,
			outputTokens: a.outputTokens,
			providerInputTokens: a.providerInputTokens,
		})),
		toolGroups: work.toolGroups.slice(beforeGroup, endGroup).map((g, i) => ({
			position: beforeGroup + i + 1,
			entryId: g.entryId,
			resultCount: g.resultEntryIds.length,
			complete: g.complete,
		})),
		...(beforeAttempt || beforeGroup ? { nextCursor: { workId, revision, beforeAttempt, beforeGroup } } : {}),
	};
}
