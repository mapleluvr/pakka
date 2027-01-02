import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID, createHash } from "node:crypto";
import { readFileSync, realpathSync, existsSync, statSync, lstatSync } from "node:fs";
import { mkdir, writeFile, open, readFile, unlink, mkdtemp, rm } from "node:fs/promises";
import { DatabaseSync, backup } from "node:sqlite";
import { tmpdir } from "node:os";
import { join, resolve, relative, isAbsolute, dirname, basename, toNamespacedPath } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/chord/context";
import type { JsonValue as ChordJsonValue, JsonRepresentation } from "@earendil-works/chord/json";
import {
	Harness,
	createSession,
	createRegistry,
	defineTool,
	defineExtension,
	section,
	hook,
	GenerationTask,
	ToolTask,
	ToolResultEntry,
	AssistantEntry,
	CompactionEntry,
	defineDoc,
	defineDocFamily,
	defineEntry,
	UserEntry,
	InboxDoc,
	AgentDoc,
	defineTask,
	LiveDoc,
	UsageDoc,
	configure,
	ProviderDoc,
	type Tx,
	type Registry,
	type ConversationId,
	type Conversation,
	type Submission,
	type SubmissionId,
	type Storage,
	type Cursor,
	type EntryRecord,
	type EntryHeader,
	type EntryArchive,
	type EntryDraft,
	type EntryId,
	type TaskId,
	type ToolExecutionApi,
	type ConversationOwnership,
	type CommitObservation,
	type LiveState,
	type UsageState,
} from "@earendil-works/pi-durable";
import { createCodemodeExtension } from "@earendil-works/pi-durable/codemode";
import { CodemodeSandbox } from "@earendil-works/pi-codemode";
import {
	SqliteStorage,
	SqliteReaderVersionError,
	type SqliteReaderView,
} from "@earendil-works/pi-durable/storage/sqlite";
import {
	NodeSqliteDatabase,
	openNodeSqliteStorage,
	openNodeSqliteReader,
} from "@earendil-works/pi-durable/storage/sqlite/node";
import {
	createModels,
	createAssistantMessageEventStream,
	lazyApi,
	lazyStream,
	type Provider,
	createProvider,
	validateToolCall,
	getSupportedThinkingLevels,
	type ModelThinkingLevel,
	type Models,
	type Model,
	type Api,
	type Usage,
	type Message,
	type AssistantMessage,
} from "@earendil-works/pi-ai";
import type * as OpenAiCompletionsModule from "@earendil-works/pi-ai/api/openai-completions";
import type { Schema } from "@earendil-works/pi-schema";

let openAiCompletionsPromise: Promise<typeof OpenAiCompletionsModule> | undefined;
function loadOpenAiCompletions() {
	openAiCompletionsPromise ??= import("@earendil-works/pi-ai/api/openai-completions");
	return openAiCompletionsPromise;
}
const lazyOpenAiCompletions = lazyApi(loadOpenAiCompletions);
import { copy, hash, json } from "./artifact-journal.ts";
import { createArtifactHistoryReader } from "./artifact-history.ts";
import type { HistoricalEntryInput, HistoricalEntryContent } from "./types.ts";
import { createHistoricalWork } from "./historical-work.ts";
import type { HistoricalPlan, HistoricalWork, HistoricalWorkOptions } from "./historical-types.ts";
import type { JournalStorage, JournalMutation } from "./native-journal.ts";
import { sourceWorkPlan, type StoredSourceWork, type SourceWorkMutation } from "./source-work.ts";
import { planHistoryScan } from "./history-scan.ts";
import { AssistantTextFeed } from "./assistant-text.ts";
import { readTranscriptPage } from "./transcript-reader.ts";
import { indexEntryJson, PreviewCapacityError } from "./entry-preview.ts";
import {
	projectConversationEntry,
	readPreviewContent,
	previewLiveArguments,
	fitLivePreview,
	minimalEntryPreview,
	SavedPreview,
	type IndexedConversationEntry,
} from "./conversation-preview.ts";
import { legacyModels, primaryModels, modelReference, modelKey, modelDTO } from "./model-access.ts";
import { LifecycleTransitionRevoked, type InferenceTarget } from "./strategy-control.ts";
import {
	checkedExecutionResult,
	classifyLocalExecutionEffectState,
	executionFailureDTO,
	isPureReadOnlyExecutionMethod,
	isRecoverableExecutionFailure,
	missingExecutionFailure,
} from "./internal/execution-fault.ts";
import { classifyDurableReport } from "./internal/report-routing.ts";
import { JournalIntegrityError, isClassifiedTransientReadError } from "./internal/refresh-fault.ts";
import { RequestPreparationBlockedError, runSyncContextCheck } from "./internal/context-source.ts";
import { ObservationFeed } from "./internal/observation.ts";
import type { ObservationOptions, ObservationEvent } from "./types.ts";
import { ContextSlots } from "./internal/context-slots.ts";
import type {
	ContextRefreshOptions,
	ContextRefreshResult,
	PrimaryAttempt,
	PrimaryWork,
	PrimaryWorkQuery,
	PrimaryContinuation,
	PrimaryWorkPort,
	ProjectionPreview,
} from "./types.ts";
import { capacity, measure, limitReason, type RequestScope } from "./primary-capacity.ts";
import type { RequestEncoding, ProjectedRequest } from "./strategy-control.ts";
import { primaryHistory, primaryHolds, unresolved, type WorkRecord, type Mutable } from "./primary-work.ts";
import { emptyPrimaryError, rejection } from "./primary-stream.ts";
import {
	classifyRetry,
	retryDefault,
	validPolicy,
	settleChain,
	retriesAllowed,
	unresolvedForDispatch,
	type RetryChain,
	type RetryStep,
	type RetryTarget,
	type RetryPort,
	type RetryPolicy,
	type RetryCheck,
	type RetryCommand,
} from "./generation-retry.ts";
import type {
	HostOptions,
	WriterRecoveryOptions,
	StorageMaintenanceOptions,
	StorageMaintenance,
	WriterRecoveryReceipt,
	ArtifactReceipt,
	ArtifactSnapshot,
	ArtifactHistory,
	JsonValue,
	Proposal,
	ContextFrame,
	MessageDTO,
	ModelDTO,
	ModelCatalogReadiness,
	UsageDTO,
	InferenceRequest,
	InferenceResult,
	InferenceCallValidator,
	CompresserSession,
	CompresserSessionOptions,
	CompresserSnapshot,
	ToolInvocationScope,
	ConversationRef,
	ConversationSpec,
	ConversationConfiguration,
	ConversationConfigurationChange,
	ConversationProfileSnapshot,
	ConversationProfileWrite,
	RuntimeOptions,
	RuntimeLimits,
	RuntimeBudgetChange,
	RuntimeBudgetSnapshot,
	RuntimeBudgetReceipt,
	RuntimeBudgetQuery,
	RuntimeBudgetPage,
	RuntimeView,
	CatalogOptions,
	CatalogMember,
	CatalogEnroll,
	RuntimeCatalog,
	RuntimeStore,
	RuntimeStoreOptions,
	RuntimeStoreSnapshot,
	RuntimeRecords,
	RuntimeRecordsOptions,
	RuntimeRecordsCommit,
	RuntimeRecordsQuery,
	RuntimeRecordsReceipt,
	DeliveryReceipt,
	CatalogDeliverySpec,
	CatalogConfigurationIdentity,
	CatalogConfigurationRequest,
	CatalogConfigurationReceipt,
	JsonObject,
	ConversationProfile,
	ConversationSnapshot,
	ConversationReadOptions,
	ConversationPreviewOptions,
	AssistantTextRequest,
	AssistantTextResult,
	TranscriptRequest,
	TranscriptResult,
	ConversationContentReference,
	ConversationContentRange,
	ConversationContentChunk,
	TranscriptMessage,
	DisplayWrite,
	DisplayReceipt,
	RuntimeJobOptions,
	RuntimeJobSpec,
	RuntimeJobReceipt,
	RuntimeJobContext,
	RuntimeJobDefinition,
	RuntimeJobs,
	RuntimeContextSource,
	StoredConversationOptions,
	StoredConversationQuery,
	StoredConversationResult,
	ConversationHistoryPage,
} from "./types.ts";

import { fileSubject, nativeFileAccess, nativeToolInput } from "./internal/execution-paths.ts";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import {
	FileError,
	ExecutionError,
	type ExecutionEnv,
	type FileErrorCode,
	type ExecutionErrorCode,
} from "@earendil-works/pi-durable/env";
import {
	createReadTool,
	createWriteTool,
	createEditTool,
	createBashTool,
	createPowerShellTool,
} from "@earendil-works/pi-durable/tools";
import type {
	ExecutionAccess,
	ExecutionConfiguration,
	ExecutionDriver,
	ExecutionEnvironment,
	ExecutionTarget,
	LocalExecutionOptions,
	NativeExecutionTool,
} from "./execution-types.ts";
import {
	buildProfileApprovalDescriptor,
	computeDeclarationDigest,
	evaluateManagedReopen,
	evaluateSingleHostReopen,
	stableDigest,
	type ProfileApprovalBuildInput,
	type ProfileApprovalDescriptor,
	type RuntimeEvolutionAuditEntry,
} from "./internal/approval-descriptor.ts";
import {
	mergeModelToolsAdd,
	searchDeferredToolCandidates,
	updateAdmittedFacets,
	validateDeferredToolAdmissionCas,
	type DeferredToolCandidate,
} from "./internal/facet-admission.ts";
import {
	bindToolInvocation,
	invocationFor,
	TOOL_OUTPUT_LIMITS_V1,
	unbindToolInvocation,
	validateAndNormalizeToolResult,
	validateToolDeclarationFields,
} from "./internal/tool-contract.ts";
import type {
	RuntimeProfileChange,
	RuntimeProfileMigrationOptions,
	RuntimeProfileMigrationResult,
} from "./types.ts";

export { invocationFor, TOOL_OUTPUT_LIMITS_V1 };

import { agentFacetSource, AgentFacetRevoked, type AgentFacet } from "./agent-facet.ts";
import {
	profileBaseName,
	profileExtensionName,
	profileFacetName,
	validProfileWrite,
} from "./composed-profile.ts";

// Fixed public filesystem operations. The count is the number of arguments before signal/Context.
const executionMethods = {
	absolutePath: 1,
	joinPath: 1,
	readTextFile: 1,
	readTextLines: 2,
	readBinaryFile: 1,
	writeFile: 2,
	appendFile: 2,
	truncateFile: 2,
	flushFile: 1,
	renameFile: 2,
	fileInfo: 1,
	listDir: 1,
	listFiles: 2,
	canonicalPath: 1,
	exists: 1,
	createDir: 2,
	remove: 2,
	createTempDir: 1,
	createTempFile: 1,
	openBinaryReader: 2,
	openTextLineReader: 1,
	openDirReader: 1,
	watch: 2,
	exec: 2,
} as const;
type ExecutionCalls = Record<string, (...args: any[]) => any>;
const readerMethods: Record<string, Readonly<Record<string, number>>> = {
	openBinaryReader: { info: 0, read: 2, scanLines: 1 },
	openTextLineReader: { readLine: 0 },
	openDirReader: { next: 1 },
	watch: {},
};
const executionScopes = new WeakMap<object, () => Promise<ExecutionAccess>>();
class ExecutionAccessRevoked extends Error {}

/** Only a currently executing, authentic Pakka tool invocation can acquire this facade. */
export async function executionFor(scope: ToolInvocationScope): Promise<ExecutionAccess> {
	const acquire = scope && executionScopes.get(scope);
	if (!acquire) throw new Error("Execution invocation is inactive or foreign");
	return acquire();
}
function executionContext(signal?: AbortSignal) {
	return signal ? withAbortSignal(signal, BACKGROUND_CONTEXT) : BACKGROUND_CONTEXT;
}
function nativeExecutionFailure(error: any, command = false) {
	if (command) {
		const codes = ["aborted", "timeout", "shell_unavailable", "spawn_error", "callback_error", "unknown"];
		const result = new ExecutionError(
			(codes.includes(error.code) ? error.code : "unknown") as ExecutionErrorCode,
			error.message,
		);
		if (error.spillPath !== undefined) result.spillPath = error.spillPath;
		return result;
	}
	const codes = [
		"aborted",
		"not_found",
		"permission_denied",
		"not_directory",
		"is_directory",
		"invalid",
		"not_supported",
		"unknown",
	];
	return new FileError(
		(codes.includes(error.code) ? error.code : "unknown") as FileErrorCode,
		error.message,
		error.path,
	);
}

/** Explicit ambient local execution, not a sandbox. All native objects remain in this module. */
export function createLocalExecutionEnvironment(options: LocalExecutionOptions): ExecutionEnvironment {
	const native = new NodeExecutionEnv({
		cwd: options.cwd,
		shellPath: options.shellPath,
		shellEnv: options.shellEnv ? { ...options.shellEnv } : undefined,
	});
	const resources = new Set<() => Promise<void>>();
	const commands = new Set<Promise<unknown>>();
	let closing: Promise<void> | undefined;
	const check = () => {
		if (closing) throw new Error("Execution environment is closed");
	};
	const convert = (
		result: any,
		method: string,
		args: readonly unknown[] = [],
		abortedBeforeStart = false,
	): any => {
		checkedExecutionResult(result);
		if (!result.ok) {
			const effectState = classifyLocalExecutionEffectState(
				method,
				args,
				result.error.code,
				abortedBeforeStart,
			);
			return copy({ ok: false, error: executionFailureDTO(result.error, effectState) });
		}
		if (readerMethods[method]) {
			const reader = result.value as ExecutionCalls;
			let closed: Promise<void> | undefined;
			const close = () =>
				(closed ??= Promise.resolve()
					.then(() => reader.close(BACKGROUND_CONTEXT))
					.then(() => {
						resources.delete(close);
					}));
			resources.add(close);
			const facade: Record<string, unknown> = { close, ...(method === "watch" ? { mode: reader.mode } : {}) };
			for (const [name, count] of Object.entries(readerMethods[method]!)) {
				facade[name] = async (...args: any[]) => {
					check();
					if (closed) throw new Error("Execution reader is closed");
					const aborted = Boolean(args[count]?.aborted);
					const value = await reader[name]!(...args.slice(0, count), executionContext(args[count]));
					return convert(value, name === "read" ? "readBinaryFile" : name, args, aborted);
				};
			}
			return Object.freeze({ ok: true, value: Object.freeze(facade) });
		}
		return copy({
			ok: true,
			value:
				method === "readBinaryFile" ? { base64: Buffer.from(result.value).toString("base64") } : result.value,
		});
	};
	const result: Record<string, unknown> = { id: native.id, cwd: native.cwd };
	for (const [method, count] of Object.entries(executionMethods)) {
		result[method] = async (...raw: any[]) => {
			check();
			// SAFETY: method is from the fixed public operation table; the callable is checked and retains its native receiver.
			const fn = (native as unknown as ExecutionCalls)[method];
			if (typeof fn !== "function") return missingExecutionFailure(method);
			const args = Array.from({ length: count }, (_, i) => raw[i]);
			const abortedBeforeStart = Boolean(raw[count]?.aborted);
			const context = executionContext(raw[count]);
			if ((method === "writeFile" || method === "appendFile") && typeof args[1] !== "string")
				args[1] = Buffer.from(args[1].base64, "base64");
			if (method === "exec" && args[1]) {
				const { onOutput, ...options } = args[1];
				args[1] = {
					...copy(options),
					...(onOutput
						? { onOutput: (text: string, _context: unknown, info: unknown) => onOutput(text, copy(info)) }
						: {}),
				};
			}
			if (method === "watch") {
				const onChange = args[1];
				args[1] = (change: any) =>
					onChange(copy(change.error ? { error: executionFailureDTO(change.error) } : change));
			}
			const pending = Promise.resolve(fn.apply(native, [...args, context]));
			if (method === "exec") commands.add(pending);
			try {
				return convert(await pending, method, args, abortedBeforeStart);
			} finally {
				commands.delete(pending);
			}
		};
	}
	result.cleanup = () =>
		(closing ??= Promise.resolve().then(async () => {
			await native.cleanup(BACKGROUND_CONTEXT);
			await Promise.all(commands);
			await Promise.all([...resources].map((close) => close()));
		}));
	// SAFETY: every public method is installed from the fixed operation table, with signal and result/handle conversion.
	return Object.freeze(result) as unknown as ExecutionEnvironment;
}

/** A driver is trusted host code, but its data and resource handles never become native Pi objects outside here. */
function nativeExecutionEnvironment(driver: ExecutionDriver): ExecutionEnv {
	const result: Record<string, unknown> = { id: driver.id, cwd: driver.cwd, cleanup: () => driver.cleanup() };
	const convert = (value: any, method: string): any => {
		checkedExecutionResult(value);
		if (!value.ok) return { ok: false, error: nativeExecutionFailure(value.error, method === "exec") };
		if (readerMethods[method]) {
			const source = value.value as ExecutionCalls;
			const reader: Record<string, unknown> = {
				close: () => source.close(),
				...(method === "watch" ? { mode: source.mode } : {}),
			};
			for (const [name, count] of Object.entries(readerMethods[method]!))
				reader[name] = async (...args: any[]) =>
					convert(
						await source[name]!(...args.slice(0, count), args[count]?.abortSignal),
						name === "read" ? "readBinaryFile" : name,
					);
			return { ok: true, value: reader };
		}
		return {
			ok: true,
			value:
				method === "readBinaryFile"
					? Buffer.from(value.value.base64, "base64")
					: structuredClone(value.value),
		};
	};
	for (const [method, count] of Object.entries(executionMethods)) {
		result[method] = async (...raw: any[]) => {
			// SAFETY: only fixed public operation names are selected; absent optional driver methods fail explicitly below.
			const fn = (driver as unknown as ExecutionCalls)[method];
			if (typeof fn !== "function") return convert(missingExecutionFailure(method), method);
			const args = Array.from({ length: count }, (_, i) => raw[i]);
			const context = raw[count];
			if ((method === "writeFile" || method === "appendFile") && typeof args[1] !== "string")
				args[1] = { base64: Buffer.from(args[1]).toString("base64") };
			if (method === "exec" && args[1]) {
				const { onOutput, ...options } = args[1];
				args[1] = {
					...copy(options),
					...(onOutput ? { onOutput: (text: string, info: unknown) => onOutput(text, context, info) } : {}),
				};
			}
			if (method === "watch") {
				const onChange = args[1];
				args[1] = (change: any) =>
					onChange(change.error ? { error: nativeExecutionFailure(change.error) } : structuredClone(change));
			}
			return convert(await fn.apply(driver, [...args, context?.abortSignal]), method);
		};
	}
	// SAFETY: all required native methods are installed, translating Context/results and retaining native handles here.
	return result as unknown as ExecutionEnv;
}

function boundExecutionAccess(
	driver: ExecutionDriver,
	check: () => void,
	admit: () => void,
	track: <T>(work: () => Promise<T>) => Promise<T>,
	signal: AbortSignal | undefined,
	resources: Set<() => Promise<void>>,
	onMutationAttempt?: () => void,
): ExecutionAccess {
	const invoke = <T>(work: () => Promise<T>): Promise<T> => {
		try {
			admit();
			return track(work);
		} catch (error) {
			return Promise.reject(error);
		}
	};
	const result: Record<string, unknown> = { id: driver.id, cwd: driver.cwd };
	const convert = async (value: any, method: string): Promise<any> => {
		checkedExecutionResult(value);
		if (!value.ok && !isRecoverableExecutionFailure(method, value.error!))
			throw new Error(`Execution effects are unconfirmed: ${value.error!.message}`);
		if (!value.ok || !readerMethods[method]) {
			check();
			return copy(value);
		}
		const source = value.value as ExecutionCalls;
		let closed: Promise<void> | undefined;
		const close = () =>
			(closed ??= Promise.resolve()
				.then(() => source.close())
				.then(() => {
					resources.delete(close);
				}));
		resources.add(close);
		try {
			check();
		} catch (error) {
			await close();
			throw error;
		}
		const reader: Record<string, unknown> = { close, ...(method === "watch" ? { mode: source.mode } : {}) };
		for (const [name, count] of Object.entries(readerMethods[method]!))
			reader[name] = (...args: any[]) =>
				invoke(async () => {
					check();
					if (closed) throw new ExecutionAccessRevoked("Execution reader is closed");
					const callSignal =
						signal && args[count] ? AbortSignal.any([signal, args[count]]) : (signal ?? args[count]);
					const data = await source[name]!(...args.slice(0, count).map((value) => copy(value)), callSignal);
					return convert(data, name);
				});
		return Object.freeze({ ok: true, value: Object.freeze(reader) });
	};
	for (const [method, count] of Object.entries(executionMethods))
		result[method] = (...raw: any[]) =>
			invoke(async () => {
				check();
				// SAFETY: method belongs to the fixed public table; optional driver methods are tested before calling.
				const fn = (driver as unknown as ExecutionCalls)[method];
				if (typeof fn !== "function") return missingExecutionFailure(method);
				if (!isPureReadOnlyExecutionMethod(method)) onMutationAttempt?.();
				const args = Array.from({ length: count }, (_, i) => raw[i]);
				let capturedOutputCallbackError: Error | undefined;
				if (method === "exec" && args[1]) {
					const { onOutput, ...options } = args[1];
					args[1] = {
						...copy(options),
						...(onOutput
							? {
									onOutput: (text: string, info: unknown) => {
										if (capturedOutputCallbackError !== undefined) return;
										try {
											check();
										} catch (error) {
											if (error instanceof ExecutionAccessRevoked) return;
											throw error;
										}
										try {
											onOutput(text, copy(info));
										} catch (error) {
											// Capture observer callback failures without aborting child/spill settlement.
											// Once child exit & spill settle cleanly, return a structured callback_error without sealing Host.
											capturedOutputCallbackError = error instanceof Error ? error : new Error(String(error));
										}
									},
								}
							: {}),
					};
					args[0] = copy(args[0]);
				} else if (method === "watch") {
					const onChange = args[1];
					args[0] = copy(args[0]);
					args[1] = (change: unknown) => {
						try {
							check();
						} catch {
							return;
						}
						onChange(copy(change));
					};
				} else for (let i = 0; i < count; i++) args[i] = copy(args[i]);
				const callSignal =
					signal && raw[count] ? AbortSignal.any([signal, raw[count]]) : (signal ?? raw[count]);
				const rawResult = await fn.apply(driver, [...args, callSignal]);
				if (method === "exec" && capturedOutputCallbackError !== undefined) {
					checkedExecutionResult(rawResult);
					if (rawResult.ok) {
						check();
						const spillPath =
							rawResult.value && typeof (rawResult.value as { spillPath?: unknown }).spillPath === "string"
								? (rawResult.value as { spillPath: string }).spillPath
								: undefined;
						return copy({
							ok: false,
							error: {
								code: "callback_error" as const,
								message: capturedOutputCallbackError.message,
								...(spillPath ? { spillPath } : {}),
							},
						});
					}
				}
				return convert(rawResult, method);
			});
	// SAFETY: all access methods are installed with invocation checks; cleanup is deliberately absent from this facade.
	return Object.freeze(result) as unknown as ExecutionAccess;
}

export type AdapterFrame = Pick<
	ContextFrame,
	| "sessionId"
	| "durableSessionId"
	| "conversationId"
	| "providerSessionId"
	| "cwd"
	| "leafId"
	| "entries"
	| "activeEntryIds"
	| "projection"
	| "model"
	| "usage"
>;

export interface RunScopeToken {}

const currentTool = new AsyncLocalStorage<ToolInvocationScope>();

export interface AdapterControl {
	project(
		signal?: AbortSignal,
		slots?: ContextFrame["contextSlots"],
		encoding?: RequestEncoding,
	): Promise<ProjectedRequest>;
	runScope(): RunScopeToken;
	checkInvocation(scope: ToolInvocationScope): void;
	configurationChanged(): void;
	invoke<T>(run: RunScopeToken, callback: (scope: ToolInvocationScope) => Promise<T>): Promise<T>;
}

export type Notice =
	| { type: "changed" }
	| { type: "consumed"; id: string }
	| { type: "committed"; id: string; entryId: string }
	| { type: "blocked"; id: string; reason: string }
	| { type: "generation_error"; id?: string; reason: string }
	| { type: "unknown"; id: string; reason: string }
	| { type: "released"; id: string; reason: string }
	| { type: "failed"; reason: string; sessionId?: string };

function clean<T>(value: unknown): T {
	try {
		return structuredClone(value) as T;
	} catch {
		try {
			return JSON.parse(JSON.stringify(value)) as T;
		} catch {
			return value as T;
		}
	}
}

/** Explicit display projection: excludes system changes, configuration, provider identity and opaque native fields. */
function transcriptMessage(message: Message): TranscriptMessage | undefined {
	if (message.role === "system") return undefined;
	const content =
		typeof message.content === "string"
			? message.content
			: message.content.map((part) => {
					switch (part.type) {
						case "text":
							return { type: "text", text: part.text };
						case "thinking":
							return { type: "thinking", thinking: part.thinking };
						case "image":
							return { type: "image", data: part.data, mimeType: part.mimeType };
						case "toolCall":
							return { type: "toolCall", id: part.id, name: part.name, arguments: part.arguments };
						default:
							throw new Error("Unsupported native display content");
					}
				});
	return storedJson<TranscriptMessage>({
		role: message.role,
		content,
		...(message.role === "assistant"
			? {
					stopReason: message.stopReason,
					...(typeof message.errorMessage === "string" ? { errorMessage: message.errorMessage } : {}),
				}
			: {}),
		...(message.role === "toolResult"
			? { toolCallId: message.toolCallId, toolName: message.toolName, isError: message.isError }
			: {}),
	});
}
function usageDTO(usage?: Usage): UsageDTO {
	return {
		input: usage?.input ?? 0,
		output: usage?.output ?? 0,
		cacheRead: usage?.cacheRead ?? 0,
		cacheWrite: usage?.cacheWrite ?? 0,
		totalTokens: usage?.totalTokens ?? 0,
		cost: usage?.cost?.total ? usage.cost.total : null,
	};
}

// Both offline and live readers scan newest first. Reserve the cursor before admitting any row.
function rowBudget(envelope: object, maxBytes: number) {
	return (
		maxBytes -
		Buffer.byteLength(
			JSON.stringify({ ...envelope, entries: [], entriesTruncated: false, olderBeforeId: "9".repeat(20) }),
		)
	);
}

async function previewRows(
	headers: { readonly items: readonly EntryHeader[]; readonly next?: unknown },
	conversationId: string,
	envelope: object,
	maxBytes: number,
	authorize: () => void,
	load: (header: EntryHeader) => Promise<ConversationSnapshot["entries"][number]>,
	measured?: (min: number, next: number) => void,
) {
	const entries: ConversationSnapshot["entries"][number][] = [];
	const budget = rowBudget(envelope, maxBytes);
	let remaining = budget,
		next = Infinity;
	for (const header of headers.items) {
		let entry: ConversationSnapshot["entries"][number];
		try {
			entry = await load(header);
		} catch (error) {
			if (!(error instanceof PreviewCapacityError)) throw error;
			entry = { id: String(header.id), conversationId, kind: "pakka.preview-truncated", messages: [] };
		}
		authorize();
		const size = Buffer.byteLength(JSON.stringify(entry)) + (entries.length ? 1 : 0);
		if (
			size > remaining ||
			entry.messages.length > 256 ||
			entry.messages.some((m) => Array.isArray(m.content) && m.content.length > 256)
		) {
			if (!entries.length) {
				// A minimal preview depends on the exact remaining bytes.
				entries.push(minimalEntryPreview(entry, remaining));
				measured = undefined;
			} else next = budget - remaining + size;
			break;
		}
		entries.push(entry);
		remaining -= size;
	}
	measured?.(budget - remaining, next);
	const older = headers.next !== undefined || entries.length < headers.items.length;
	const first = entries.at(-1);
	return {
		entries: entries.reverse(),
		entriesTruncated: older,
		...(older && first ? { olderBeforeId: first.id } : {}),
	};
}

function previewState(
	live: Readonly<LiveState> | undefined,
	usage: Readonly<UsageState> | undefined,
): Pick<ConversationSnapshot, "live" | "usage"> {
	const total = { ...usageDTO() };
	for (const item of [...Object.values(usage?.models ?? {}), ...Object.values(usage?.tools ?? {})]) {
		const value = usageDTO(item);
		total.input += value.input;
		total.output += value.output;
		total.cacheRead += value.cacheRead;
		total.cacheWrite += value.cacheWrite;
		total.totalTokens += value.totalTokens;
		if (value.cost !== null) total.cost = (total.cost ?? 0) + value.cost;
	}
	const snippet = (value: string) =>
		value.length <= 4096
			? value
			: value.slice(0, 1024) + "\n… [live display preview] …\n" + value.slice(-1024);
	const original = live?.generation?.message;
	let message: TranscriptMessage | undefined;
	if (original) {
		const content = original.content.slice(0, 256).map((part) => {
			if (part.type === "text") return { ...part, text: snippet(part.text) };
			if (part.type === "thinking") return { ...part, thinking: snippet(part.thinking) };
			if (part.type === "toolCall") return { ...part, arguments: previewLiveArguments(part.arguments) };
			return part;
		});
		message = transcriptMessage({
			...original,
			content,
			...(original.errorMessage === undefined ? {} : { errorMessage: snippet(original.errorMessage) }),
		});
		if (message?.stopReason === "pending") {
			const { stopReason: _pending, ...partial } = message;
			message = partial;
		}
	}
	return {
		live: {
			busy: live?.run !== undefined,
			...(message ? { message } : {}),
			tools: (live?.tools ?? []).slice(0, 256).map((tool) => ({
				callId: tool.callId,
				name: tool.name,
				// A parked tool remains in progress under the existing public DTO.
				status: tool.status === "sleeping" || tool.status === "waiting" ? "running" : tool.status,
				...(tool.taskId === undefined ? {} : { taskId: String(tool.taskId) }),
				...(tool.output === undefined ? {} : { output: snippet(tool.output) }),
				...(tool.droppedBytes === undefined ? {} : { droppedBytes: tool.droppedBytes }),
				...(tool.droppedLines === undefined ? {} : { droppedLines: tool.droppedLines }),
			})),
		},
		usage: total,
	};
}

export function messageText(message: unknown): string {
	const m = message as { content?: unknown; summary?: string };
	if (m.summary) return m.summary;
	if (typeof m.content === "string") return m.content;
	return Array.isArray(m.content)
		? m.content.map((b) => (b as { text?: string })?.text ?? "").join("\n")
		: "";
}

export interface GovernedConversation {
	readonly request: InferenceRequest;
	readonly cap: number;
	readonly timeoutMs: number;
	readonly signal: AbortSignal;
	readonly source: {
		readonly jobId: string;
		readonly planId: string;
		readonly sessionId: string;
		readonly conversationId: string;
	};
	readonly validateCall?: InferenceCallValidator;
	check(): void;
	begin(): Promise<string>;
	complete(attemptId: string, output: Omit<InferenceResult, "attemptId">): Promise<InferenceResult>;
	reserve(): Promise<boolean>;
}
type CompresserPolicy = {
	sessionId: string;
	status: "open" | "sealed";
	toolCallingTolerance: number;
	unresolvedErrorTolerance: number;
	lastError: CompresserSnapshot["lastError"];
	conversations: Record<string, string>;
};
type CompresserJobState = {
	jobId: string;
	planId: string;
	sourceSessionId: string;
	sourceConversationId: string;
	fingerprint: string;
	status: "running" | "completed" | "failed" | "quarantined";
	pendingAttempt: string | null;
	result: JsonRepresentation<InferenceResult> | null;
	sealed: boolean;
	toolErrors: number;
	unresolvedErrors: number;
	lastError: CompresserSnapshot["lastError"];
	incidents: Record<string, true>;
};
const CompresserPolicyDoc = defineDoc<CompresserPolicy>({
	kind: "pakka.compresser",
	version: 2,
	migrate: () => {
		throw new MutationDenied("Aggregate Compresser policy requires explicit Conversation-scope migration");
	},
	scope: "session",
	checkpointWhen: () => true,
	initial: () => ({
		sessionId: "",
		status: "open",
		toolCallingTolerance: 0,
		unresolvedErrorTolerance: 0,
		lastError: null,
		conversations: {},
	}),
});
const CompresserJobDoc = defineDoc<CompresserJobState>({
	kind: "pakka.compresser-job",
	version: 2,
	migrate: () => {
		throw new MutationDenied("Legacy Compresser job requires explicit Conversation-scope migration");
	},
	scope: "conversation",
	history: "latest",
	fork: "initial",
	checkpointWhen: () => true,
	initial: () => ({
		jobId: "",
		planId: "",
		sourceSessionId: "",
		sourceConversationId: "",
		fingerprint: "",
		status: "running",
		pendingAttempt: null,
		result: null,
		sealed: false,
		toolErrors: 0,
		unresolvedErrors: 0,
		lastError: null,
		incidents: {},
	}),
});
type AuxiliaryModel = {
	model: Model<Api>;
	apiKey?: string;
	headers?: Record<string, string>;
	registry?: Models;
	checkAccess?(requestModel?: Model<Api>): void;
};
const CompressorPolicy = CompresserPolicyDoc,
	CompressorJob = CompresserJobDoc;
const HistorianPolicyDoc = defineDoc<CompresserPolicy>({
	kind: "pakka.historian",
	version: 1,
	scope: "session",
	checkpointWhen: () => true,
	initial: () => ({
		sessionId: "",
		status: "open",
		toolCallingTolerance: 0,
		unresolvedErrorTolerance: 0,
		lastError: null,
		conversations: {},
	}),
});
const HistorianJobDoc = defineDoc<CompresserJobState>({
	kind: "pakka.historian-job",
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	checkpointWhen: () => true,
	initial: () => ({
		jobId: "",
		planId: "",
		sourceSessionId: "",
		sourceConversationId: "",
		fingerprint: "",
		status: "running",
		pendingAttempt: null,
		result: null,
		sealed: false,
		toolErrors: 0,
		unresolvedErrors: 0,
		lastError: null,
		incidents: {},
	}),
});
const HistorianDirectoryDoc = defineDocFamily<{ conversationId: string }, null>({
	kind: "pakka.historian-directory",
	version: 1,
	scope: "session",
	family: true,
	checkpointWhen: () => true,
	initial: () => ({ conversationId: "" }),
});
const nativeCompresserSessions = new WeakMap<
	CompresserSession,
	{
		kind: "compresser" | "historian";
		readonly sessionId: string;
		active(jobId: string): boolean;
		retired(
			source: GovernedConversation["source"],
			request: InferenceRequest,
			check: () => void,
		): Promise<void>;
		check(jobId?: string): void;
		run(input: GovernedConversation, model: AuxiliaryModel): Promise<InferenceResult>;
		recover(source: GovernedConversation["source"], request: InferenceRequest): Promise<InferenceResult>;
	}
>();
const COMPLETE_REWRITE =
	"Preserve your earlier analysis. Call the submission tool again and REWRITE THE ENTIRE COMPLETE candidate with every required field; never submit a patch or merge with an earlier invalid candidate.";

/** One explicit native container; the public facade contains no Pi handles or inference authority. */
export async function createCompresserSession(
	original: CompresserSessionOptions,
): Promise<CompresserSession> {
	return createAuxiliarySession(original, "compresser");
}
export async function createHistorianSession(original: CompresserSessionOptions): Promise<CompresserSession> {
	return createAuxiliarySession(original, "historian");
}
async function createAuxiliarySession(
	original: CompresserSessionOptions,
	purpose: "compresser" | "historian",
): Promise<CompresserSession> {
	const CompresserPolicyDoc = purpose === "historian" ? HistorianPolicyDoc : CompressorPolicy;
	const CompresserJobDoc = purpose === "historian" ? HistorianJobDoc : CompressorJob;
	const options = { ...original, storageDir: resolve(original.storageDir) };
	if (
		!original.storageDir ||
		[options.toolCallingTolerance, options.unresolvedErrorTolerance].some(
			(n) => !Number.isSafeInteger(n) || n < 1,
		)
	)
		throw new Error("Invalid explicit Compresser Session storage/tolerances");
	await mkdir(options.storageDir, { recursive: true });
	const release = await claimWriter(options.storageDir);
	const models = createModels(),
		registry = createRegistry();
	let harness: Harness;
	let database: OwnedSqlite | undefined;
	let closed = false,
		fatal: string | undefined;
	const sealedJobs = new Set<string>();
	let cached: CompresserPolicy;
	const active = new Map<
		string,
		{ fingerprint: string; operation: Promise<InferenceResult>; conversation?: Conversation }
	>();
	try {
		harness = await Harness.open(
			await openPersistentStorage(options.storageDir, false, (owner) => {
				database = owner;
			}),
			{
				models,
				registry,
				settings: {
					...(purpose === "historian" ? { documentRetentionMs: 0, contextRetentionMs: 0 } : {}),
					stream: { maxRetries: 0 },
					retry: { enabled: false, maxRetries: 0 },
					compaction: { enabled: false },
					toolExecution: "sequential",
					afterFailedRun: "continue",
				},
				onReport: (error) => {
					fatal ??= "Compresser native report: " + String(error);
					const reason = fatal;
					if (harness)
						void harness
							.commit(async (tx) => {
								const policy = await tx.doc(CompresserPolicyDoc);
								if (policy.status === "open") {
									policy.status = "sealed";
									policy.lastError = { reason, incidentId: "native-report", conversationId: "", jobId: "" };
								}
							}, BACKGROUND_CONTEXT)
							.catch(() => {});
				},
			},
			BACKGROUND_CONTEXT,
		);
		const previous = await harness.snapshot(CompresserPolicyDoc, BACKGROUND_CONTEXT);
		if (!previous) {
			const inspection = await harness.inspect(BACKGROUND_CONTEXT);
			const root = await harness.root(BACKGROUND_CONTEXT),
				frame = await root.context(BACKGROUND_CONTEXT);
			if (frame.entries.length || inspection.tasks.length || inspection.submissions.length)
				throw new Error("Storage is not an owned Compresser Session");
		}
		cached = await harness.commit(async (tx) => {
			const policy = await tx.doc(CompresserPolicyDoc);
			if (!policy.sessionId)
				Object.assign(policy, {
					sessionId: randomUUID(),
					toolCallingTolerance: options.toolCallingTolerance,
					unresolvedErrorTolerance: options.unresolvedErrorTolerance,
				});
			if (
				policy.toolCallingTolerance !== options.toolCallingTolerance ||
				policy.unresolvedErrorTolerance !== options.unresolvedErrorTolerance
			)
				throw new MutationDenied("Compresser Session policy changed; reopening cannot reset tolerances");
			for (const [jobId, id] of Object.entries(policy.conversations)) {
				const job = await tx.doc(CompresserJobDoc, conversationId(id));
				if (!job.jobId || job.status === "running" || job.pendingAttempt) {
					const wasQuarantined = job.status === "quarantined";
					job.status = "quarantined";
					job.sealed = true;
					if (!wasQuarantined || !job.lastError)
						job.lastError = {
							reason:
								"Unconfirmed Compresser job on reopen; source authority and model effects cannot be replayed",
							incidentId: "reopen:" + jobId,
							conversationId: id,
							jobId,
						};
				}
				if (job.sealed) sealedJobs.add(jobId);
			}
			return storedJson<CompresserPolicy>(policy);
		}, BACKGROUND_CONTEXT);
		// Persisted native work has no refreshed source authority or provider wiring.
		// Stop it while the Harness is paused before unrelated new jobs can resume.
		for (const id of Object.values(cached.conversations))
			await (await harness.conversation(conversationId(id), BACKGROUND_CONTEXT))?.abort(BACKGROUND_CONTEXT);
	} catch (error) {
		if (harness!) await harness.close(BACKGROUND_CONTEXT).catch(() => {});
		await database?.close();
		await release();
		throw error;
	}
	const guard = (jobId?: string) => {
		if (closed) throw new Error("Compresser Session closed");
		// Shared faults may contain another source's diagnostics; expose only a generic refusal.
		if (fatal || cached.status === "sealed")
			throw new Error("Compresser Session unavailable after an internal fault");
		if (jobId && sealedJobs.has(jobId)) throw new Error("Compressor Conversation sealed");
	};
	async function commit<T>(change: (tx: Tx) => Promise<T>): Promise<T> {
		try {
			return await harness.commit(change, BACKGROUND_CONTEXT);
		} catch (error) {
			if (!(error instanceof MutationDenied)) fatal ??= "Compresser persistence unknown: " + String(error);
			throw error;
		}
	}
	async function run(input: GovernedConversation, definition: AuxiliaryModel): Promise<InferenceResult> {
		guard(input.source.jobId);
		input.check();
		const fingerprint = hash([input.source, input.request]),
			key = input.source.jobId;
		const existing = active.get(key);
		if (existing) {
			if (existing.fingerprint !== fingerprint) throw new Error("Compresser source job request changed");
			const result = await existing.operation;
			guard(key);
			input.check();
			if (result.toolCall && input.validateCall?.(copy(result.toolCall)) !== undefined)
				throw new Error("Completed Compresser candidate validation changed");
			return result;
		}
		if (purpose === "historian") {
			const saved = await harness.snapshot(HistorianDirectoryDoc, key, BACKGROUND_CONTEXT);
			if (saved?.conversationId)
				throw new MutationDenied("Original Historian job already exists; reconcile its result");
		}
		const holder = {
			fingerprint,
			operation: undefined! as Promise<InferenceResult>,
			conversation: undefined as Conversation | undefined,
		};
		holder.operation = execute().finally(() => {
			if (purpose === "historian") active.delete(key);
		});
		active.set(key, holder);
		return holder.operation;
		async function execute(): Promise<InferenceResult> {
			const providerId = "pakka-compresser-" + key;
			let extension: ReturnType<typeof defineExtension> | undefined;
			try {
				return await executeNative();
			} finally {
				if (purpose === "historian") {
					try {
						await holder.conversation?.abort(BACKGROUND_CONTEXT);
						await holder.conversation?.waitForIdle(BACKGROUND_CONTEXT);
					} catch (error) {
						fatal ??= "Historian cleanup could not confirm idle: " + String(error);
						throw error;
					} finally {
						try {
							if (extension) registry.uninstall(extension);
						} finally {
							models.deleteProvider(providerId);
							sealedJobs.delete(key);
						}
					}
				}
			}
			async function executeNative(): Promise<InferenceResult> {
				const outputTool = input.request.outputTool!;
				let currentAttempt: string | undefined, answer: AssistantMessage | undefined;
				let localFault: string | undefined;
				let latest: InferenceResult | undefined,
					diagnostic: string | undefined,
					validCall: InferenceResult["toolCall"];
				const rounds: InferenceResult[] = [];
				let child: Conversation;
				const raw = new Map<number, { id: string; text: string; bytes: number }>();
				const providerApi = {
					...lazyOpenAiCompletions,
					streamSimple: (
						model: Parameters<typeof OpenAiCompletionsModule.streamSimple>[0],
						transcript: Parameters<typeof OpenAiCompletionsModule.streamSimple>[1],
						streamOptions: Parameters<typeof OpenAiCompletionsModule.streamSimple>[2],
					) => {
						raw.clear();
						return lazyStream(
							model,
							async () => {
								const oac = await loadOpenAiCompletions();
								return oac.streamSimple(model, transcript, {
									...streamOptions,
									maxRetries: 0,
									timeoutMs: input.timeoutMs,
									headers: { ...definition.headers, ...streamOptions?.headers },
									onProviderStreamEvent: async (event, currentModel) => {
										await streamOptions?.onProviderStreamEvent?.(event, currentModel);
										const packet = event as {
											choices?: {
												delta?: {
													tool_calls?: { index: number; id?: string; function?: { arguments?: string } }[];
												};
											}[];
										};
										for (const choice of packet?.choices ?? [])
											for (const call of choice.delta?.tool_calls ?? []) {
												const value = raw.get(call.index) ?? { id: "", text: "", bytes: 0 };
												if (call.id) value.id = call.id;
												const delta = call.function?.arguments ?? "";
												value.bytes += Buffer.byteLength(delta, "utf8");
												if (value.bytes <= 262144) value.text += delta;
												raw.set(call.index, value);
											}
									},
								});
							},
							undefined,
							streamOptions?.signal,
						);
					},
				};
				if (definition.registry) {
					const source = definition.registry;
					const stream: Provider["streamSimple"] = (_model, transcript, streamOptions) => {
						raw.clear();
						const incoming = source.streamSimple({ ...definition.model, maxTokens: input.cap }, transcript, {
							...streamOptions,
							apiKey: undefined,
							headers: undefined,
							maxRetries: 0,
							timeoutMs: input.timeoutMs,
							onPayload: async (payload, model) => {
								const adjusted = await streamOptions?.onPayload?.(payload, model);
								checkRequest(model);
								return adjusted;
							},
						});
						const outgoing = createAssistantMessageEventStream();
						void (async () => {
							for await (const event of incoming) {
								if (event.type === "toolcall_start" || event.type === "toolcall_delta") {
									const part = event.partial.content[event.contentIndex];
									const value = raw.get(event.contentIndex) ?? { id: "", text: "", bytes: 0 };
									if (part?.type === "toolCall") value.id = part.id;
									if (event.type === "toolcall_delta") {
										value.bytes += Buffer.byteLength(event.delta, "utf8");
										if (value.bytes <= 262144) value.text += event.delta;
									}
									raw.set(event.contentIndex, value);
								}
								outgoing.push(event);
							}
							outgoing.end(await incoming.result());
						})();
						return outgoing;
					};
					models.setProvider({
						id: providerId,
						name: definition.model.name,
						auth: {
							apiKey: {
								name: "Configured auxiliary model",
								resolve: async () => ({ auth: { apiKey: "internal-forwarded" } }),
							},
						},
						getModels: () => [{ ...definition.model, provider: providerId, maxTokens: input.cap }],
						stream: () => {
							throw new Error("Governed auxiliary Conversations use streamSimple");
						},
						streamSimple: stream,
					});
				} else
					models.setProvider(
						createProvider({
							id: providerId,
							name: providerId,
							baseUrl: definition.model.baseUrl,
							auth: {
								apiKey: {
									name: "Host-approved auxiliary model",
									resolve: async () => ({
										auth: { apiKey: definition.apiKey, baseUrl: definition.model.baseUrl },
									}),
								},
							},
							api: { "openai-completions": providerApi },
							models: [
								{
									...definition.model,
									api: "openai-completions",
									provider: providerId,
									maxTokens: input.cap,
								},
							],
						}),
					);
				const check = () => {
					guard(key);
					input.signal.throwIfAborted();
					input.check();
				};
				let refusedAttempt: string | undefined;
				function checkRequest(requestModel?: Model<Api>) {
					try {
						definition.checkAccess?.(requestModel);
					} catch (error) {
						// Durable can block this hop before afterResponse. Bind positive
						// evidence of a local refusal to this attempt alone.
						refusedAttempt = currentAttempt;
						throw error;
					}
					check();
				}
				async function quarantine(error: unknown) {
					localFault ??= "Unconfirmed source completion: " + String(error);
					sealedJobs.add(key);
					await commit(async (tx) => {
						const job = await tx.doc(CompresserJobDoc, child.id);
						job.status = "quarantined";
						job.sealed = true;
						job.lastError = {
							reason: localFault!,
							incidentId: currentAttempt ?? "source-fault",
							conversationId: String(child.id),
							jobId: key,
						};
						// The pending attempt is retained: an unknown external audit is not a completion/refund.
					});
				}
				async function record(
					output: Omit<InferenceResult, "attemptId">,
				): Promise<InferenceResult | undefined> {
					if (localFault) return;
					if (!currentAttempt) throw new Error("Compresser response lacks an exact request reservation");
					const attempt = currentAttempt;
					try {
						latest = await input.complete(attempt, output);
					} catch (error) {
						await quarantine(error);
						return;
					}
					rounds.push(latest);
					await commit(async (tx) => {
						const job = await tx.doc(CompresserJobDoc, child.id);
						job.pendingAttempt = null;
						job.result = storedJson<JsonRepresentation<InferenceResult>>(latest!);
						if (output.status !== "completed" && output.reason !== undefined)
							job.lastError = {
								reason: output.reason,
								incidentId: attempt + ":response",
								conversationId: String(child.id),
								jobId: key,
							};
					});
					currentAttempt = undefined;
					return latest;
				}
				function output(
					status: InferenceResult["status"],
					reason?: string,
				): Omit<InferenceResult, "attemptId"> {
					const known =
						answer &&
						[
							answer.usage.input,
							answer.usage.output,
							answer.usage.cacheRead,
							answer.usage.cacheWrite,
							answer.usage.totalTokens,
						].some((n) => Number.isFinite(n) && n > 0);
					return {
						status,
						modelKey: input.request.modelKey,
						...(reason ? { reason } : {}),
						usageStatus: known ? "known" : "unknown",
						...(known ? { usage: usageDTO(answer!.usage) } : {}),
					};
				}
				async function finish(status: CompresserJobState["status"]) {
					await commit(async (tx) => {
						const job = await tx.doc(CompresserJobDoc, child.id);
						job.status = status;
					});
				}
				async function incident(kind: "toolErrors" | "unresolvedErrors", reason: string, id: string) {
					const sealed = await commit(async (tx) => {
						const job = await tx.doc(CompresserJobDoc, child.id);
						if (!job.sealed && !job.incidents[id]) {
							job.incidents[id] = true;
							job[kind]++;
							job.lastError = { reason, incidentId: id, conversationId: String(child.id), jobId: key };
							if (
								job.toolErrors >= options.toolCallingTolerance ||
								job.unresolvedErrors >= options.unresolvedErrorTolerance
							) {
								job.sealed = true;
								job.status = "failed";
							}
						}
						return job.sealed;
					});
					if (sealed) sealedJobs.add(key);
				}
				async function steer(reason: string, attemptId: string) {
					check();
					await child.submit(
						{
							type: "input",
							whenBusy: "steer",
							requestId: "repair-" + attemptId,
							content: reason + "\n" + COMPLETE_REWRITE,
						},
						BACKGROUND_CONTEXT,
					);
				}
				const nativeTool = defineTool({
					...outputTool,
					parameters: outputTool.parameters as Schema,
					replay: "unsafe",
					execute: async (_args, api, context) => {
						try {
							check();
						} catch (error) {
							return {
								output: [{ type: "text", text: String(error) }],
								isError: true,
								control: { terminate: true },
							};
						}
						if (!validCall || diagnostic !== undefined)
							return {
								output: [
									{
										type: "text",
										text: (diagnostic ?? "No validated complete submission") + "\n" + COMPLETE_REWRITE,
									},
								],
								isError: true,
							};
						const result = await record({ ...output("completed"), toolCall: validCall });
						if (!result)
							return {
								output: [
									{
										type: "text",
										text: "Source completion is unconfirmed; this Conversation is quarantined.",
									},
								],
								isError: true,
								control: { terminate: true },
							};
						check();
						await api.commit(async (tx) => {
							checkAuthority(check);
							const job = await tx.doc(CompresserJobDoc, child.id);
							job.status = result.status;
						}, context);
						return {
							output: [
								{
									type: "text",
									text: "Complete candidate recorded; host artifact adoption remains separate.",
								},
							],
							...(result.status === "completed" ? {} : { isError: true }),
							control: { terminate: true },
						};
					},
				});
				extension = defineExtension({
					name: providerId,
					tools: [nativeTool],
					hooks: [
						hook(ToolTask, {
							beforeTool: () => {
								try {
									check();
								} catch (error) {
									return { block: String(error) };
								}
								if (diagnostic !== undefined || !validCall)
									return { block: (diagnostic ?? "No complete output envelope") + "\n" + COMPLETE_REWRITE };
							},
						}),
						hook(GenerationTask, {
							beforeRequest: async (request) => {
								try {
									check();
									currentAttempt = await input.begin();
									answer = undefined;
									diagnostic = undefined;
									validCall = undefined;
									await commit(async (tx) => {
										const job = await tx.doc(CompresserJobDoc, child.id);
										job.pendingAttempt = currentAttempt!;
									});
									checkRequest();
									if (!(await input.reserve())) throw new Error("Session auxiliary attempt budget exhausted");
									checkRequest();
									return { messages: request.messages, check: checkRequest };
								} catch (error) {
									if (currentAttempt) await record(output("failed", String(error)));
									await finish(localFault || latest?.status === "quarantined" ? "quarantined" : "failed");
									return { block: String(error) };
								}
							},
							afterResponse: async (message) => {
								answer = message;
								try {
									check();
								} catch (error) {
									await record(output("quarantined", String(error)));
									await finish("quarantined");
									return;
								}
								if (message.stopReason === "error") {
									// A rejected dispatch cannot be repaired by sending this source again.
									if (currentAttempt && currentAttempt === refusedAttempt) {
										if (await record(output("failed", "Configured inference unavailable")))
											await finish("failed");
										return;
									}
									const attempt = currentAttempt!,
										reason = message.errorMessage ?? "Provider request failed";
									if (!(await record(output("failed", reason)))) return;
									await incident("unresolvedErrors", reason, attempt + ":provider");
									if (!sealedJobs.has(key)) await steer(reason, attempt);
									return;
								}
								const calls = message.content.filter((p) => p.type === "toolCall");
								if (
									message.stopReason !== "toolUse" ||
									calls.length !== 1 ||
									calls[0].name !== outputTool.name
								) {
									diagnostic = "Expected exactly one complete declared submission call";
									return;
								}
								try {
									const call = calls[0],
										wire = [...raw.values()].find((value) => value.id === call.id);
									if (
										!wire ||
										wire.bytes > 262144 ||
										!isDeepStrictEqual(JSON.parse(wire.text), call.arguments)
									)
										throw new Error("Incomplete or normalized raw JSON");
									json(call.arguments);
									const parameters = { ...outputTool, parameters: outputTool.parameters as Schema };
									if (
										!isDeepStrictEqual(validateToolCall([parameters], structuredClone(call)), call.arguments)
									)
										throw new Error("Submission requires parameter coercion");
									const candidate = copy({
										id: call.id,
										name: call.name,
										arguments: call.arguments as JsonObject,
									});
									diagnostic = input.validateCall?.(candidate);
									if (diagnostic !== undefined && typeof diagnostic !== "string")
										throw new Error("Candidate validation must return a diagnostic string or undefined");
									if (diagnostic === undefined) validCall = candidate;
								} catch (error) {
									diagnostic = String(error);
								}
							},
							onYield: async (message): Promise<undefined> => {
								if (!currentAttempt) return;
								const attempt = currentAttempt,
									reason = "No complete submission: " + message.stopReason;
								if (!(await record(output("failed", reason)))) return;
								await incident("unresolvedErrors", reason, attempt + ":yield");
								if (!sealedJobs.has(key)) await steer(reason, attempt);
							},
							afterTools: async (_assistant, ids) => {
								if (!currentAttempt || localFault) return;
								const entries = await commit((tx) =>
									Promise.all(ids.map((id) => tx.entry(ToolResultEntry, id))),
								);
								const errors = entries.filter(
									(entry) => entry?.model?.[0]?.role === "toolResult" && entry.model[0].isError,
								);
								const reason =
									diagnostic ??
									(errors.length
										? messageText(errors.at(-1)!.model?.[0])
										: "No complete submission was recorded");
								const attempt = currentAttempt;
								if (!(await record(output("failed", reason)))) return;
								for (const entry of errors)
									await incident("toolErrors", reason, attempt + ":tool:" + entry!.id);
								if (!errors.length) await incident("unresolvedErrors", reason, attempt + ":empty-tools");
								if (errors.length)
									await commit(async (tx) => {
										for (const entry of errors) {
											const message = entry!.model![0]!;
											await tx.appendEntry(child.id, {
												kind: "pakka.compresser-rewrite",
												data: { resultEntryId: String(entry!.id) },
												edits: [
													{
														target: entry!.id,
														action: "replace",
														messages: [
															{
																...message,
																content: [{ type: "text", text: reason + "\n" + COMPLETE_REWRITE }],
															},
														],
													},
												],
											});
										}
									});
							},
						}),
					],
				});
				registry.install(extension);
				child = await harness.createConversation(
					{
						ownership: { kind: "ownerless" },
						agent: {
							model: { provider: providerId, modelId: definition.model.id },
							extensions: [extension],
							tools: [nativeTool],
							thinkingLevel: input.request.thinkingLevel ?? "off",
							instructions: input.request.systemPrompt ?? "",
						},
					},
					BACKGROUND_CONTEXT,
				);
				holder.conversation = child;
				await commit(async (tx) => {
					checkAuthority(check);
					const policy = await tx.doc(CompresserPolicyDoc),
						job = await tx.doc(CompresserJobDoc, child.id);
					policy.conversations[key] = String(child.id);
					if (purpose === "historian") {
						const directory = await tx.doc(HistorianDirectoryDoc, key, null);
						if (directory.conversationId) throw new MutationDenied("Historian job identity already occupied");
						directory.conversationId = String(child.id);
					}
					Object.assign(job, {
						jobId: key,
						planId: input.source.planId,
						sourceSessionId: input.source.sessionId,
						sourceConversationId: input.source.conversationId,
						fingerprint,
					});
					cached = storedJson<CompresserPolicy>(policy);
				});
				const abort = () => {
					void child.abort(BACKGROUND_CONTEXT).catch((error) => {
						fatal ??= "Compresser abort unknown: " + String(error);
					});
				};
				input.signal.addEventListener("abort", abort, { once: true });
				try {
					check();
					harness.resume();
					const submission = await child.submit(
						{ type: "input", requestId: "source-" + key, content: input.request.prompt, whenBusy: "reject" },
						BACKGROUND_CONTEXT,
					);
					await submission.wait(BACKGROUND_CONTEXT);
					await child.waitForIdle(BACKGROUND_CONTEXT);
					if (localFault) throw new Error(localFault);
					if (currentAttempt)
						await record(
							currentAttempt === refusedAttempt
								? output("failed", "Configured inference unavailable")
								: output("quarantined", "Compresser run ended without a confirmed output"),
						);
					if (!latest) throw new Error("Compresser ended without an inference reservation");
					if (latest.status === "completed") {
						try {
							check();
						} catch (error) {
							latest = { ...latest, status: "quarantined", reason: String(error) };
						}
					}
					const reported = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };
					let cost: number | null = 0;
					for (const round of rounds) {
						for (const field of ["input", "output", "cacheRead", "cacheWrite", "totalTokens"] as const)
							reported[field] += round.usage?.[field] ?? 0;
						cost = cost !== null && round.usage?.cost != null ? cost + round.usage.cost : null;
					}
					latest = copy({
						...latest,
						compresser: {
							sessionId: cached.sessionId,
							conversationId: String(child.id),
							attemptIds: rounds.map((round) => round.attemptId),
							usageStatus: rounds.every((round) => round.usageStatus === "known") ? "known" : "unknown",
							reportedUsage: { ...reported, cost },
						},
					});
					await commit(async (tx) => {
						const job = await tx.doc(CompresserJobDoc, child.id);
						job.status = latest!.status;
						job.result = storedJson<JsonRepresentation<InferenceResult>>(latest!);
						if (purpose === "historian" && !job.pendingAttempt && job.status !== "quarantined") {
							const policy = await tx.doc(CompresserPolicyDoc);
							delete policy.conversations[key];
							cached = storedJson<CompresserPolicy>(policy);
						}
					});
					return latest;
				} catch (error) {
					if (currentAttempt || fatal) {
						const reason = localFault ?? "Unconfirmed Compresser completion: " + String(error);
						sealedJobs.add(key);
						await commit(async (tx) => {
							const job = await tx.doc(CompresserJobDoc, child.id),
								policy = await tx.doc(CompresserPolicyDoc);
							job.status = "quarantined"; // Keep the pending reservation; uncertainty is not a release.
							job.sealed = true;
							job.lastError = {
								reason,
								incidentId: currentAttempt ?? "native-fault",
								conversationId: String(child.id),
								jobId: key,
							};
							if (fatal && policy.status === "open") {
								policy.status = "sealed";
								policy.lastError = {
									reason,
									incidentId: currentAttempt ?? "native-fault",
									conversationId: String(child.id),
									jobId: key,
								};
							}
							cached = storedJson<CompresserPolicy>(policy);
						}).catch(() => {
							/* A failed seal write leaves the fatal latch and pending on-disk work for fail-closed reopen. */
						});
					}
					throw error;
				} finally {
					input.signal.removeEventListener("abort", abort);
				}
			}
		}
	}
	let closing: Promise<void> | undefined;
	const facade: CompresserSession = Object.freeze({
		snapshot: async (): Promise<CompresserSnapshot> =>
			commit(async (tx) => {
				const policy = await tx.doc(CompresserPolicyDoc),
					conversations: CompresserSnapshot["conversations"][number][] = [];
				for (const [jobId, id] of Object.entries(policy.conversations)) {
					const job = await tx.doc(CompresserJobDoc, conversationId(id));
					conversations.push({
						conversationId: id,
						jobId,
						planId: job.planId,
						sourceSessionId: job.sourceSessionId,
						sourceConversationId: job.sourceConversationId,
						status: job.status,
						sealed: job.sealed,
						toolErrors: job.toolErrors,
						unresolvedErrors: job.unresolvedErrors,
						lastError: storedJson<CompresserSnapshot["lastError"]>(job.lastError),
					});
				}
				return copy({
					sessionId: policy.sessionId,
					status: policy.status,
					toolCallingTolerance: policy.toolCallingTolerance,
					unresolvedErrorTolerance: policy.unresolvedErrorTolerance,
					lastError: storedJson<CompresserSnapshot["lastError"]>(policy.lastError),
					conversations,
				});
			}),
		close: () =>
			(closing ??= (async () => {
				closed = true;
				try {
					await Promise.allSettled(
						[...active.values()].map((item) => item.conversation?.abort(BACKGROUND_CONTEXT)),
					);
					await Promise.allSettled([...active.values()].map((item) => item.operation));
					await harness.close(BACKGROUND_CONTEXT);
					await database?.close();
					await release();
				} catch (error) {
					throw new Error("Compresser storage closure could not be confirmed; writer retained", {
						cause: error,
					});
				}
			})()),
	});
	nativeCompresserSessions.set(facade, {
		kind: purpose,
		sessionId: cached.sessionId,
		active: (jobId) => active.has(jobId),
		async retired(source, request, check) {
			guard();
			checkAuthority(check);
			if (purpose !== "historian" || active.has(source.jobId))
				throw new MutationDenied("Original Historian execution is still active");
			await commit(async (tx) => {
				checkAuthority(check);
				if (active.has(source.jobId)) throw new MutationDenied("Original Historian execution became active");
				const directory = await tx.doc(HistorianDirectoryDoc, source.jobId, null);
				if (!directory.conversationId) return;
				const job = await tx.doc(CompresserJobDoc, conversationId(directory.conversationId));
				if (job.jobId !== source.jobId || job.fingerprint !== hash([source, request]))
					throw new MutationDenied("Historian retirement identity mismatch");
				const policy = await tx.doc(CompresserPolicyDoc);
				delete policy.conversations[source.jobId];
				cached = storedJson<CompresserPolicy>(policy);
			});
			sealedJobs.delete(source.jobId);
			checkAuthority(check);
		},
		check: guard,
		run,
		async recover(source, request) {
			guard(source.jobId);
			const id =
				purpose === "historian"
					? (await harness.snapshot(HistorianDirectoryDoc, source.jobId, BACKGROUND_CONTEXT))?.conversationId
					: cached.conversations[source.jobId];
			if (!id) throw new Error("Compresser has no confirmed result for the original source job");
			const job = await harness.snapshot(CompresserJobDoc, conversationId(id), BACKGROUND_CONTEXT);
			if (
				!job ||
				job.jobId !== source.jobId ||
				job.planId !== source.planId ||
				job.sourceSessionId !== source.sessionId ||
				job.sourceConversationId !== source.conversationId ||
				job.fingerprint !== hash([source, request]) ||
				job.status !== "completed" ||
				job.sealed ||
				job.pendingAttempt ||
				!job.result
			)
				throw new Error("Compresser result identity, request or completion is unconfirmed");
			const result = storedJson<InferenceResult>(job.result);
			if (
				result.status !== "completed" ||
				!result.compresser ||
				result.compresser.sessionId !== cached.sessionId ||
				result.compresser.conversationId !== id ||
				!result.compresser.attemptIds.includes(result.attemptId)
			)
				throw new Error("Compresser result envelope is not a complete fixed result");
			return copy(result);
		},
	});
	return facade;
}

const SQLITE_DESCRIPTION = Object.freeze({
	schema: "pakka.storage.v1",
	backend: "sqlite",
	schemaVersion: 1,
	file: "main.sqlite",
	durability: "full",
});
const SQLITE_APPLICATION_ID = 0x50414b4b;
type OwnedSqlite = { close(): Promise<void> };

/** Identity checks are read-only even in the presence of a hot rollback journal. */
async function probeExistingStorage(
	storageDir: string,
	opened: (owner: OwnedSqlite) => void = () => {},
): Promise<void> {
	const file = join(storageDir, SQLITE_DESCRIPTION.file);
	let stored: unknown;
	try {
		stored = JSON.parse(await readFile(join(storageDir, "storage.json"), "utf8"));
	} catch (error) {
		throw new Error("Storage description is corrupt", { cause: error });
	}
	if (hash(stored) !== hash(SQLITE_DESCRIPTION))
		throw new Error("Storage description/backend identity mismatch");
	const reader = await open(file, "r");
	try {
		const header = Buffer.alloc(16),
			result = await reader.read(header, 0, 16, 0);
		if (result.bytesRead !== 16 || header.toString() !== "SQLite format 3\0")
			throw new Error("Storage file is not a SQLite database");
	} finally {
		await reader.close();
	}
	// Windows backup and staging paths can exceed MAX_PATH. Keep the canonical identity
	// for comparisons and pass its extended spelling only at the SQLite boundary.
	const probe = new DatabaseSync(toNamespacedPath(file), { readOnly: true });
	const owner: OwnedSqlite = {
		close: async () => {
			if (probe.isOpen) probe.close();
			if (probe.isOpen) throw new Error("SQLite identity reader closure unknown");
		},
	};
	opened(owner);
	try {
		if (probe.prepare("PRAGMA application_id").get()?.application_id !== SQLITE_APPLICATION_ID)
			throw new Error("SQLite storage application identity mismatch");
	} finally {
		await owner.close();
	}
}
function assertExitedWriter(pid: number): void {
	try {
		process.kill(pid, 0);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ESRCH") return;
		throw new Error("Writer process liveness is unknown; recovery refused", { cause: error });
	}
	throw new Error("Writer process is alive; recovery refused");
}
/** Trusted local maintenance: reconcile one dead claim, never acquire model authority. */
export async function recoverStorageWriter(options: WriterRecoveryOptions): Promise<WriterRecoveryReceipt> {
	return releaseOriginalWriter(options);
}
async function releaseOriginalWriter(
	options: WriterRecoveryOptions,
	managed?: { original: string; check: () => void },
): Promise<WriterRecoveryReceipt> {
	const expected = options?.expectedClaim;
	if (
		typeof options?.storageDir !== "string" ||
		!Number.isSafeInteger(expected?.pid) ||
		expected.pid <= 0 ||
		typeof expected?.nonce !== "string" ||
		!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(expected.nonce)
	)
		throw new Error("Invalid writer recovery identity");
	const storageDir = realpathSync(options.storageDir),
		path = join(storageDir, "pakka-writer.json"),
		gatePath = join(storageDir, "pakka-maintenance.json");
	if (!statSync(storageDir).isDirectory() || !lstatSync(path).isFile() || lstatSync(path).isSymbolicLink())
		throw new Error("Writer claim file identity mismatch");
	const original = await readFile(path, "utf8");
	if (managed && (original !== managed.original || lstatSync(path).nlink !== 1))
		throw Error("Preserved writer changed");
	let claim;
	try {
		claim = JSON.parse(original);
	} catch (error) {
		throw new Error("Writer claim is corrupt; recovery refused", { cause: error });
	}
	if (
		claim?.schema !== "pakka.writer.v1" ||
		Object.keys(claim).length !== 3 ||
		claim.pid !== expected.pid ||
		claim.nonce !== expected.nonce
	)
		throw new Error("Writer claim identity changed; recovery refused");
	assertExitedWriter(claim.pid);
	await probeExistingStorage(storageDir);
	let gate;
	try {
		gate = await open(gatePath, "wx");
	} catch (error) {
		throw new Error("Storage maintenance is locked; recovery refused", { cause: error });
	}
	const marker = { schema: "pakka.maintenance.v1", pid: process.pid, nonce: randomUUID() };
	let published = false;
	try {
		await gate.writeFile(JSON.stringify(marker) + "\n");
		await gate.sync();
		await gate.close();
		published = true;
		await probeExistingStorage(storageDir);
		assertExitedWriter(claim.pid);
		if (
			(await readFile(path, "utf8")) !== original ||
			!lstatSync(path).isFile() ||
			lstatSync(path).isSymbolicLink()
		)
			throw new Error("Writer claim changed during maintenance; recovery refused");
		if (managed) {
			if (lstatSync(path).nlink !== 1) throw Error("Writer claim linked during maintenance");
			managed.check();
		}
		await unlink(path);
		return copy({
			status: "released" as const,
			storageFile: join(storageDir, SQLITE_DESCRIPTION.file),
			pid: claim.pid,
			nonce: claim.nonce,
		});
	} finally {
		if (published) {
			let current;
			try {
				current = JSON.parse(await readFile(gatePath, "utf8"));
			} catch (error) {
				throw new Error("Maintenance claim is unknown; release refused", { cause: error });
			}
			if (current?.nonce !== marker.nonce) throw new Error("Maintenance claim changed; release refused");
			await unlink(gatePath);
		} else {
			await gate.close();
		}
	}
}

async function readRuntimeRecord(view: SqliteReaderView): Promise<RuntimeRecord | undefined> {
	const record = await view.findDocument(
		{ kind: RuntimeDoc.definition.kind, scope: { kind: "session" } },
		"current",
		BACKGROUND_CONTEXT,
	);
	if (!record) return undefined;
	const saved = await view.document(record.id, "current", BACKGROUND_CONTEXT);
	if (!saved?.value) throw new Error("Missing stored runtime document");
	return (
		saved.version === RuntimeDoc.definition.version
			? saved.value
			: RuntimeDoc.definition.migrate!(
					saved.value as Parameters<NonNullable<typeof RuntimeDoc.definition.migrate>>[0],
					saved.version,
				)
	) as RuntimeRecord;
}

// Opening the writer can irreversibly migrate the SQLite indexes. Verify the owner first.
async function maintenanceOwner(storageDir: string, expected: string | undefined) {
	const reader = await openNodeSqliteReader(toNamespacedPath(join(storageDir, SQLITE_DESCRIPTION.file)));
	try {
		const identity = await reader.snapshot(async (view) => {
			const requiresWriterMigration = view.requiresWriterMigration;
			const runtime = await readRuntimeRecord(view);
			if (runtime) return { sessionId: runtime.sessionId, kind: "runtime" as const, requiresWriterMigration };
			const record = await view.findDocument(
				{ kind: CompresserPolicyDoc.definition.kind, scope: { kind: "session" } },
				"current",
				BACKGROUND_CONTEXT,
			);
			const saved = record && (await view.document(record.id, "current", BACKGROUND_CONTEXT));
			if (!saved || saved.version !== CompresserPolicyDoc.definition.version)
				throw new Error("Maintenance Session identity mismatch");
			return { sessionId: saved.value.sessionId, kind: "compresser" as const, requiresWriterMigration };
		}, BACKGROUND_CONTEXT);
		const { sessionId, kind } = identity;
		if (typeof sessionId !== "string" || !sessionId || (expected !== undefined && expected !== sessionId))
			throw new Error("Maintenance Session identity mismatch");
		if (kind === "compresser") return { ...identity, cwd: undefined };
		const provenance = JSON.parse(
			await readFile(join(storageDir, "provenance.json"), "utf8"),
		) as ProvenanceData;
		if (
			provenance.sessionId !== sessionId ||
			typeof provenance.cwd !== "string" ||
			!isAbsolute(provenance.cwd)
		)
			throw new Error("Maintenance provenance identity mismatch");
		return { ...identity, cwd: provenance.cwd };
	} finally {
		await reader.close(BACKGROUND_CONTEXT);
	}
}

/** Read an existing Runtime or Compresser without acquiring a writer or starting recovery. */
export async function inspectStorageCompatibility(
	options: {
		readonly storageDir: string;
	} & ({ readonly expectedSessionId: string } | { readonly inventory: true }),
) {
	const storageDir = realpathSync(options.storageDir);
	const inventory = !("expectedSessionId" in options) && options.inventory === true;
	const expected = "expectedSessionId" in options ? options.expectedSessionId : undefined;
	if (resolve(options.storageDir) !== storageDir || (!inventory && !expected))
		throw new Error("Maintenance physical storage identity mismatch");
	await probeExistingStorage(storageDir);
	const { sessionId, kind, requiresWriterMigration } = await maintenanceOwner(storageDir, expected);
	return Object.freeze({ sessionId, kind, requiresWriterMigration });
}

function maintenanceStores(options: Pick<StorageMaintenanceOptions, "stores">) {
	const approved = new Map(options.stores.map((value) => [value.namespace, copy(value)]));
	if (
		approved.size !== options.stores.length ||
		options.stores.some(
			(value) =>
				!validKey(value.namespace) ||
				!Number.isSafeInteger(value.maxBytes) ||
				value.maxBytes < 1 ||
				value.maxBytes > 16 * 1024 * 1024,
		)
	)
		throw new Error("Invalid approved maintenance namespaces");
	return approved;
}

/** Read registered metadata from one saved snapshot. No Harness, kernel, writer claim or recovery. */
export async function readStoredRuntimeMetadata(
	options: Pick<StorageMaintenanceOptions, "storageDir" | "stores"> & { readonly expectedSessionId: string },
) {
	const storageDir = realpathSync(options.storageDir);
	if (resolve(options.storageDir) !== storageDir || !options.expectedSessionId)
		throw new Error("Maintenance physical storage identity mismatch");
	const approved = maintenanceStores(options);
	await probeExistingStorage(storageDir);
	const reader = await openNodeSqliteReader(toNamespacedPath(join(storageDir, SQLITE_DESCRIPTION.file)));
	try {
		return await reader.snapshot(async (view) => {
			const runtime = await readRuntimeRecord(view);
			if (!runtime || runtime.sessionId !== options.expectedSessionId || !runtime.resources.root)
				throw new Error("Maintenance Session identity mismatch");
			const stores: Record<string, RuntimeStoreSnapshot> = Object.create(null);
			for (const [key, selected] of approved) {
				const record = await view.findDocument(
					{ kind: CoordinatorDoc.definition.kind, scope: { kind: "session" }, key },
					"current",
					BACKGROUND_CONTEXT,
				);
				if (!record) {
					stores[key] = { version: 0, data: {} };
					continue;
				}
				const saved = await view.document(record.id, "current", BACKGROUND_CONTEXT);
				if (
					!saved ||
					saved.version !== CoordinatorDoc.definition.version ||
					hash(saved.value.options) !== hash(selected)
				)
					throw new Error("Maintenance store options conflict");
				const { version, data } = saved.value as unknown as RuntimeStoreSnapshot;
				if (
					!Number.isSafeInteger(version) ||
					version < 0 ||
					!data ||
					typeof data !== "object" ||
					Array.isArray(data) ||
					Buffer.byteLength(JSON.stringify(data)) > selected.maxBytes
				)
					throw new Error("Invalid stored coordinator state");
				stores[key] = { version, data };
			}
			return copy({
				stores,
				conversationIds: Object.values(runtime.resources).map((ref) => ref.conversationId),
			});
		}, BACKGROUND_CONTEXT);
	} finally {
		await reader.close(BACKGROUND_CONTEXT);
	}
}

/** Offline kernel only: no registry, scheduler, provider, tool or extension is installed. */
export async function openStorageMaintenance(
	options: StorageMaintenanceOptions,
): Promise<StorageMaintenance> {
	const storageDir = realpathSync(options.storageDir);
	if (resolve(options.storageDir) !== storageDir || !lstatSync(storageDir).isDirectory())
		throw new Error("Maintenance physical storage identity mismatch");
	const approved = maintenanceStores(options);
	const { inspection, expectedSessionId } = options;
	if (inspection !== undefined && inspection !== "isolated-snapshot")
		throw new Error("Invalid maintenance inspection mode");
	await probeExistingStorage(storageDir);
	const unlock = await claimWriter(storageDir, true);
	let scratch: string | undefined;
	const release = async () => {
		try {
			await unlock();
		} finally {
			if (scratch) await rm(scratch, { recursive: true, force: true });
		}
	};
	let owner: OwnedSqlite | undefined;
	let session: ReturnType<typeof createSession> | undefined;
	let closed = false,
		inspectionFailed = false;
	try {
		const { sessionId, kind, cwd, requiresWriterMigration } = await maintenanceOwner(
			storageDir,
			expectedSessionId,
		);
		if (!inspection && options.preserveSchema && requiresWriterMigration !== false)
			throw new Error("Storage migration required. Please use the original CLI for recovery.");
		if (inspection) {
			// Exercise the candidate writer on a consistent SQLite backup, including any committed WAL.
			scratch = await mkdtemp(join(tmpdir(), "pk-probe-"));
			const source = new DatabaseSync(toNamespacedPath(join(storageDir, SQLITE_DESCRIPTION.file)), {
				readOnly: true,
			});
			try {
				await backup(source, toNamespacedPath(join(scratch, SQLITE_DESCRIPTION.file)));
			} finally {
				source.close();
			}
			await writeFile(join(scratch, "storage.json"), JSON.stringify(SQLITE_DESCRIPTION), {
				mode: 0o600,
				flag: "wx",
			});
		}
		const storage = await openPersistentStorage(scratch ?? storageDir, true, (value) => {
			owner = value;
		});
		session = createSession(storage, { documentRetentionMs: 0 });
		const kernel = session;
		const runtime = await kernel.snapshot(RuntimeDoc, BACKGROUND_CONTEXT);
		const policy = runtime ?? (await kernel.snapshot(CompresserPolicyDoc, BACKGROUND_CONTEXT));
		if (policy?.sessionId !== sessionId || (runtime ? "runtime" : "compresser") !== kind)
			throw new Error("Maintenance Session identity changed");
		const ready = () => {
			if (closed || inspectionFailed) throw new Error("Maintenance is closed/unknown");
		};
		const choice = (namespace: string) => {
			ready();
			const selected = approved.get(namespace);
			if (!selected) throw new MutationDenied("Unapproved maintenance namespace");
			return selected;
		};
		const checkOptions = (actual: RuntimeStoreOptions, expected: RuntimeStoreOptions) => {
			if (hash(actual) !== hash(expected)) throw new MutationDenied("Maintenance store options conflict");
		};
		return Object.freeze({
			identity: Object.freeze({
				sessionId,
				storageDir,
				...(cwd ? { cwd } : {}),
				kind,
			}),
			snapshot: async (namespace: string) => {
				const selected = choice(namespace);
				const state = await kernel.snapshot(CoordinatorDoc, namespace, BACKGROUND_CONTEXT);
				ready();
				if (!state) return copy({ version: 0, data: {} });
				checkOptions(state.options, selected);
				return copy({ version: state.version, data: state.data });
			},
			work: async () => {
				ready();
				try {
					return await kernel.commit(async (tx) => {
						let pendingTasks = 0,
							queuedInputs = 0;
						const digest = createHash("sha256"),
							sample: {
								kind: "task" | "input" | "record";
								id: string;
								conversationId: string;
								state: string;
								definition?: string;
							}[] = [];
						let cursor: Parameters<typeof storage.scanTasks>[2];
						do {
							const page = await tx.scanTasks({ order: "ascending" }, 64, cursor);
							for (const task of page.items)
								if (task.state.status !== "terminal") {
									pendingTasks++;
									digest.update("task:" + JSON.stringify(task) + "\n");
									if (sample.length < 128)
										sample.push({
											kind: "task",
											id: String(task.id),
											conversationId: String(task.conversationId),
											state: task.state.status,
											definition: task.kind,
										});
								}
							cursor = page.next;
						} while (cursor);
						cursor = undefined;
						do {
							const page = await storage.scanSubmissions(
								{ order: "ascending" },
								64,
								cursor,
								BACKGROUND_CONTEXT,
							);
							for (const input of page.items)
								if (input.status === "queued" || input.status === "placed") {
									queuedInputs++;
									digest.update("input:" + JSON.stringify(input) + "\n");
									if (sample.length < 128)
										sample.push({
											kind: "input",
											id: String(input.id),
											conversationId: String(input.conversationId),
											state: input.status,
										});
								}
							cursor = page.next;
						} while (cursor);
						const records = await tx.doc(RecordWorkDoc);
						const entries = Object.entries(records.items).sort(([a], [b]) => a.localeCompare(b));
						for (const [address, item] of entries) {
							const current = await tx.doc(RecordCellDoc, address, null);
							if (
								!current.data ||
								hash(current.data) !== item.fingerprint ||
								address !== hash([item.namespace, "key", item.key])
							)
								throw new Error("Record work checkpoint mismatch");
							digest.update("record:" + JSON.stringify(item) + "\n");
							if (sample.length < 128)
								sample.push({
									kind: "record",
									id: item.key,
									conversationId: "",
									state: item.state,
									definition: item.namespace,
								});
						}
						ready();
						return copy({
							pendingRecords: entries.length,
							pendingTasks,
							queuedInputs,
							fingerprint: digest.digest("hex"),
							sample,
							sampleTruncated: pendingTasks + queuedInputs + entries.length > sample.length,
						});
					}, BACKGROUND_CONTEXT);
				} catch (error) {
					inspectionFailed = true;
					throw error;
				}
			},
			commit: async (changes: Parameters<StorageMaintenance["commit"]>[0]) => {
				ready();
				if (inspection) throw new MutationDenied("Maintenance inspection is read-only");
				if (!changes.length || new Set(changes.map((value) => value.namespace)).size !== changes.length)
					throw new MutationDenied("Invalid maintenance mutation set");
				const inputs = changes.map((change) => {
					const selected = choice(change.namespace);
					if (
						!Number.isSafeInteger(change.expectedVersion) ||
						change.expectedVersion < 0 ||
						change.expectedVersion >= Number.MAX_SAFE_INTEGER
					)
						throw new MutationDenied("Invalid maintenance CAS version");
					json(change.data);
					if (Buffer.byteLength(JSON.stringify(change.data)) > selected.maxBytes)
						throw new MutationDenied("Maintenance store capacity exceeded");
					return { ...change, data: storedJson<JsonRepresentation<JsonObject>>(change.data), selected };
				});
				await kernel.commit(async (tx) => {
					for (const input of inputs) {
						const state = await tx.doc(CoordinatorDoc, input.namespace, { ...input.selected });
						checkOptions(state.options, input.selected);
						if (state.version !== input.expectedVersion) throw new MutationDenied("Maintenance CAS conflict");
						state.data = input.data;
						state.version++;
					}
				}, BACKGROUND_CONTEXT);
			},
			backup: async (destination: string) => {
				ready();
				const file = resolve(destination);
				const reserved = await open(file, "wx", 0o600);
				await reserved.close();
				const reader = new DatabaseSync(toNamespacedPath(join(storageDir, SQLITE_DESCRIPTION.file)), {
					readOnly: true,
				});
				try {
					if (reader.prepare("PRAGMA quick_check").get()?.quick_check !== "ok")
						throw new Error("Storage integrity check failed");
					await backup(reader, toNamespacedPath(file));
				} finally {
					reader.close();
				}
				ready();
				const snapshot = new DatabaseSync(toNamespacedPath(file), { readOnly: true });
				try {
					if (
						snapshot.prepare("PRAGMA application_id").get()?.application_id !== SQLITE_APPLICATION_ID ||
						snapshot.prepare("PRAGMA quick_check").get()?.quick_check !== "ok"
					)
						throw new Error("Backup identity/integrity mismatch");
				} finally {
					snapshot.close();
				}
				return copy({ sessionId, file });
			},
			close: async () => {
				if (closed) return;
				closed = true;
				try {
					await kernel.close(BACKGROUND_CONTEXT);
					const end = await kernel.closed;
					await owner?.close();
					if (end.kind === "failed" || inspectionFailed)
						throw new Error(
							inspection
								? "Maintenance probe failed"
								: "Maintenance storage outcome unknown; writer retained",
						);
				} finally {
					if (inspection) await release();
				}
				if (!inspection) await release();
			},
		});
	} catch (error) {
		let safe = true;
		if (session) {
			try {
				await session.close(BACKGROUND_CONTEXT);
				const end = await session.closed;
				safe = end.kind === "closed";
			} catch {
				safe = false;
			}
		}
		try {
			await owner?.close();
		} catch {
			safe = false;
		}
		if (safe || inspection) await release();
		throw error;
	}
}

/** Public Pi database/storage adapters, with explicit ownership before initialization. */
async function openPersistentStorage(
	storageDir: string,
	reopening: boolean,
	opened: (owner: OwnedSqlite) => void,
	beforeWriter?: () => void,
): Promise<SqliteStorage> {
	const file = join(storageDir, SQLITE_DESCRIPTION.file),
		description = join(storageDir, "storage.json");
	const existing = existsSync(description);
	if (existing) await probeExistingStorage(storageDir, opened);
	else if (reopening || existsSync(file) || existsSync(join(storageDir, "main.jsonl"))) {
		throw new Error("Storage backend identity description is missing");
	}
	beforeWriter?.();
	const handle = new DatabaseSync(toNamespacedPath(file), { timeout: 5000 }),
		database = new NodeSqliteDatabase(handle);
	let published = false;
	opened({
		close: async () => {
			try {
				await database.close();
			} catch (error) {
				// Checkpoint errors can reject facade close despite a closed handle.
				// Before publication there are no callers/tasks; close the owned handle.
				if (published) throw error;
				if (handle.isOpen) handle.close();
			} finally {
				if (handle.isOpen) throw new Error("SQLite database closure unknown; writer retained");
			}
		},
	});
	if (existing) {
		const identity = await database.get<{ application_id: number }>("PRAGMA application_id");
		if (identity?.application_id !== SQLITE_APPLICATION_ID)
			throw new Error("SQLite storage application identity mismatch");
	} else await database.exec(`PRAGMA application_id = ${SQLITE_APPLICATION_ID}`);
	await database.exec("PRAGMA journal_mode = WAL");
	await database.exec("PRAGMA synchronous = FULL");
	const mode = await database.get<{ journal_mode: string }>("PRAGMA journal_mode");
	const sync = await database.get<{ synchronous: number }>("PRAGMA synchronous");
	if (mode?.journal_mode !== "wal" || sync?.synchronous !== 2)
		throw new Error("SQLite durability configuration unavailable");
	const storage = await SqliteStorage.open(database);
	if (!existing) {
		const descriptor = await open(description, "wx");
		try {
			await descriptor.writeFile(JSON.stringify(SQLITE_DESCRIPTION) + "\n");
			await descriptor.sync();
		} finally {
			await descriptor.close();
		}
	}
	published = true;
	return storage;
}

interface ProvenanceData {
	sessionId: string;
	cwd: string;
	execution?: string;
}

type RuntimeRecord = {
	sessionId: string;
	limits: { maxConversations: number; maxPrimaryAttempts: number; maxAuxiliaryAttempts: number };
	conversationCount: number;
	budget: { primaryAttempts: number; auxiliaryAttempts: number };
	strategyAttempts: Record<string, number>;
	/** null only while upgrading a pre-policy Runtime document. */
	policyVersion: number | null;
	profiles: Record<string, string>;
	approvalDescriptor?: JsonRepresentation<ProfileApprovalDescriptor>;
	declarationDigest?: string;
	evolutionAudit?: JsonRepresentation<RuntimeEvolutionAuditEntry>[];
	resources: Record<
		string,
		{ key: string; sessionId: string; conversationId: string; incarnation: string; profile: string }
	>;
};
// Exact cwd admitted by a trusted catalog, committed alongside native configuration.
const ConversationDirectoryDoc = defineDoc<{ cwd: string | null }>({
	kind: "pakka.conversation-directory",
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	checkpointWhen: () => true,
	initial: () => ({ cwd: null }),
});
const ComposedProfileDoc = defineDoc<{ saved: JsonRepresentation<ConversationProfileWrite> | null }>({
	kind: "pakka.composed-profile",
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	checkpointWhen: () => true,
	initial: () => ({ saved: null }),
});
const ConversationAdmissionDoc = defineDoc<{ epoch: number; admittedFacets: string[] }>({
	kind: "pakka.conversation-admission",
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	checkpointWhen: () => true,
	initial: () => ({ epoch: 0, admittedFacets: [] }),
});
const RuntimeDoc = defineDoc<RuntimeRecord>({
	kind: "pakka.runtime",
	version: 3,
	checkpointWhen: () => true,
	scope: "session",
	migrate: (value, fromVersion) => {
		if (
			![1, 2].includes(fromVersion) ||
			!value.budget ||
			typeof value.budget !== "object" ||
			Array.isArray(value.budget)
		)
			throw new Error("Unsupported runtime schema");
		if (!value.strategyAttempts && value.budget.auxiliaryAttempts !== 0)
			throw new Error("Legacy managed strategy spending unknown; migration refused");
		return { ...value, strategyAttempts: value.strategyAttempts ?? {}, policyVersion: null } as RuntimeRecord;
	},
	initial: () => ({
		sessionId: "",
		limits: { maxConversations: 0, maxPrimaryAttempts: 0, maxAuxiliaryAttempts: 0 },
		conversationCount: 0,
		budget: { primaryAttempts: 0, auxiliaryAttempts: 0 },
		strategyAttempts: {},
		policyVersion: null,
		profiles: {},
		resources: {},
	}),
});

function transcriptSource(
	archive: EntryArchive,
	id: ReturnType<typeof conversationId>,
	context: ReturnType<typeof executionContext>,
	identity: readonly string[],
	check: () => void,
	load: (header: EntryHeader) => Promise<IndexedConversationEntry>,
): Parameters<typeof readTranscriptPage>[0] {
	return {
		identity,
		check,
		load,
		async header(entryId) {
			check();
			const header = await archive.header(id, entryId as EntryId, context);
			check();
			return header;
		},
		async scan(order, inclusive, limit) {
			check();
			const result = await archive.scan(
				{
					conversationId: id,
					order,
					...(inclusive === undefined
						? {}
						: order === "ascending"
							? { minEntryId: inclusive as EntryId }
							: { maxEntryId: inclusive as EntryId }),
				},
				limit,
				undefined,
				context,
			);
			check();
			return result.items;
		},
		read: (header) => async (offset, length) => {
			check();
			const chunk = await archive.read(
				id,
				header.id,
				{ offset, length, commitSeq: header.commitSeq },
				context,
			);
			check();
			if (
				!chunk ||
				chunk.commitSeq !== header.commitSeq ||
				chunk.byteLength !== header.byteLength ||
				chunk.offset !== offset
			)
				throw new StoredHistoryReadRefusal("identity-mismatch");
			return chunk.bytes;
		},
	};
}

export class StoredHistoryReadRefusal extends Error {
	readonly reason:
		| "unavailable"
		| "identity-mismatch"
		| "unsupported"
		| "invalid-source"
		| "busy"
		| "denied"
		| "invalid-request"
		| "cancelled";
	constructor(reason: StoredHistoryReadRefusal["reason"]) {
		super("Stored Conversation history read refused");
		this.name = "StoredHistoryReadRefusal";
		this.reason = reason;
	}
}

/** Read one trusted original source. The native reader never leaves this adapter or becomes a Runtime. */
export async function readStoredConversation(
	options: StoredConversationOptions,
	rawQuery: StoredConversationQuery,
): Promise<StoredConversationResult> {
	const reference = copy(options.reference),
		query = copy(rawQuery);
	const uuid = (value: unknown): value is string =>
		typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
	const object = (value: unknown): value is Record<string, unknown> =>
		!!value && typeof value === "object" && !Array.isArray(value);
	const nativeId = (value: unknown): value is string =>
		typeof value === "string" && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));
	if (
		!object(reference) ||
		Object.keys(reference).sort().join(",") !== "conversationId,sessionId" ||
		!uuid(reference.sessionId) ||
		!nativeId(reference.conversationId) ||
		!object(query) ||
		!["source", "page", "content", "search", "window"].includes(query.kind)
	)
		throw new StoredHistoryReadRefusal("invalid-request");
	const authorize = () => {
		if (options.signal?.aborted) throw new StoredHistoryReadRefusal("cancelled");
		try {
			checkAuthority(options.check);
		} catch {
			throw new StoredHistoryReadRefusal("denied");
		}
	};
	// These are source identity checks, not writer acquisition or recovery checks.
	const sourceIdentity = () => {
		authorize();
		const file = realpathSync(options.sessionFile);
		const info = statSync(file, { bigint: true });
		if (!info.isFile() || basename(file) !== "main.sqlite")
			throw new StoredHistoryReadRefusal("invalid-source");
		const text = readFileSync(join(dirname(file), "provenance.json"), "utf8");
		if (text.length > 65536) throw new StoredHistoryReadRefusal("invalid-source");
		const provenance: unknown = JSON.parse(text);
		if (!object(provenance) || provenance.sessionId !== reference.sessionId)
			throw new StoredHistoryReadRefusal("identity-mismatch");
		return {
			file,
			stamp: [file, String(info.dev), String(info.ino), String(info.birthtimeNs), text].join("\0"),
		};
	};
	try {
		const before = sourceIdentity();
		const context = executionContext(options.signal);
		const reader = await openNodeSqliteReader(toNamespacedPath(before.file));
		let result: StoredConversationResult;
		try {
			authorize();
			result = await reader.snapshot(async (read) => {
				const id = conversationId(reference.conversationId);
				const document = async (
					kind: string,
					version: number,
					scope: { kind: "session" } | { kind: "conversation"; conversationId: ConversationId },
				) => {
					authorize();
					const record = await read.findDocument({ kind, scope }, "current", context);
					authorize();
					if (!record) return undefined;
					const saved = await read.document(record.id, "current", context);
					authorize();
					// v4 adds retry.from; saved previews use only fields shared with v3.
					// Do not migrate a document while browsing an unopened Session.
					const legacyLive = kind === LiveDoc.definition.kind && version === 4 && saved?.version === 3;
					if (!saved || (saved.version !== version && !legacyLive))
						throw new StoredHistoryReadRefusal("unsupported");
					return saved.value;
				};
				const state = await document(RuntimeDoc.definition.kind, RuntimeDoc.definition.version, {
					kind: "session",
				});
				if (!state || state.sessionId !== reference.sessionId)
					throw new StoredHistoryReadRefusal("identity-mismatch");
				if (!object(state.resources) || !object(state.profiles))
					throw new StoredHistoryReadRefusal("invalid-source");
				const matches = Object.entries(state.resources).filter(
					([, row]) => object(row) && row.conversationId === reference.conversationId,
				);
				if (matches.length !== 1) throw new StoredHistoryReadRefusal("unavailable");
				const [key, row] = matches[0]!;
				if (
					!object(row) ||
					row.key !== key ||
					row.sessionId !== reference.sessionId ||
					!uuid(row.incarnation) ||
					typeof row.profile !== "string" ||
					!Object.hasOwn(state.profiles, row.profile)
				)
					throw new StoredHistoryReadRefusal("identity-mismatch");
				if (!(await read.conversation(id, context))) throw new StoredHistoryReadRefusal("unavailable");
				authorize();
				const sequence = String(read.sequence);
				if (query.kind === "source") return { kind: "source", reference, sequence };
				const bytes = (header: EntryHeader) => async (offset: number, length: number) => {
					authorize();
					const chunk = await read.entryArchive.read(
						id,
						header.id,
						{ offset, length, commitSeq: header.commitSeq },
						context,
					);
					authorize();
					if (!chunk || chunk.commitSeq !== header.commitSeq || chunk.byteLength !== header.byteLength)
						throw new StoredHistoryReadRefusal("identity-mismatch");
					return chunk.bytes;
				};
				const indexed = async (header: EntryHeader) => {
					const index = await indexEntryJson(bytes(header), header.byteLength);
					authorize();
					return projectConversationEntry(index, header, reference);
				};
				if (query.kind === "search" || query.kind === "window")
					return readTranscriptPage(
						transcriptSource(
							read.entryArchive,
							id,
							context,
							[reference.sessionId, reference.conversationId, row.incarnation, before.stamp],
							authorize,
							indexed,
						),
						query,
					);
				if (query.kind === "content") {
					const content = query.content;
					if (!content || content.source !== "entry" || !nativeId(content.entryId))
						throw new StoredHistoryReadRefusal("invalid-request");
					const header = await read.entryArchive.header(id, Number(content.entryId) as EntryId, context);
					authorize();
					if (
						!header ||
						String(header.commitSeq) !== content.revision ||
						(content.sourceConversationId !== undefined &&
							String(header.conversationId) !== content.sourceConversationId)
					)
						throw new StoredHistoryReadRefusal("identity-mismatch");
					const chunk = await readPreviewContent(await indexed(header), content, query.range, bytes(header));
					authorize();
					return { kind: "content", reference, chunk };
				}
				const pageOptions: ConversationPreviewOptions = query.options ?? {};
				if (
					!pageOptions ||
					typeof pageOptions !== "object" ||
					Array.isArray(pageOptions) ||
					Object.keys(pageOptions).some((key) => !["limit", "beforeEntryId", "maxBytes"].includes(key)) ||
					(pageOptions.limit !== undefined &&
						(!Number.isSafeInteger(pageOptions.limit) || pageOptions.limit < 1 || pageOptions.limit > 256)) ||
					(pageOptions.maxBytes !== undefined &&
						(!Number.isSafeInteger(pageOptions.maxBytes) ||
							pageOptions.maxBytes < 16384 ||
							pageOptions.maxBytes > 256 * 1024)) ||
					(pageOptions.beforeEntryId !== undefined && !nativeId(pageOptions.beforeEntryId))
				)
					throw new StoredHistoryReadRefusal("invalid-request");
				if (
					pageOptions.beforeEntryId !== undefined &&
					!(await read.entryArchive.header(id, Number(pageOptions.beforeEntryId) as EntryId, context))
				)
					throw new StoredHistoryReadRefusal("invalid-request");
				const headers = await read.entryArchive.scan(
					{
						conversationId: id,
						order: "descending",
						...(pageOptions.beforeEntryId
							? { maxEntryId: (Number(pageOptions.beforeEntryId) - 1) as EntryId }
							: {}),
					},
					pageOptions.limit ?? 64,
					undefined,
					context,
				);
				const [live, usage] = await Promise.all([
					document(LiveDoc.definition.kind, LiveDoc.definition.version, {
						kind: "conversation",
						conversationId: id,
					}),
					document(UsageDoc.definition.kind, UsageDoc.definition.version, {
						kind: "conversation",
						conversationId: id,
					}),
				]);
				// Stored native JSON was materialized without definition migration/initialization callbacks.
				const presentation = previewState(live as LiveState | undefined, usage as UsageState | undefined);
				const maxBytes = pageOptions.maxBytes ?? 256 * 1024;
				const page = {
					reference,
					sequence,
					saved: fitLivePreview(presentation.live, Math.floor(maxBytes / 2)),
					usage: presentation.usage,
				};
				const value: ConversationHistoryPage = {
					...page,
					...(await previewRows(
						headers,
						reference.conversationId,
						page,
						maxBytes,
						authorize,
						async (header) => {
							const item = await indexed(header);
							return item.entry;
						},
					)),
				};
				authorize();
				return { kind: "page", page: value };
			}, context);
		} finally {
			// Cancellation or revoked publication authority must still close the admitted native reader.
			await reader.close(BACKGROUND_CONTEXT);
		}
		if (sourceIdentity().stamp !== before.stamp) throw new StoredHistoryReadRefusal("identity-mismatch");
		authorize();
		return copy(result);
	} catch (error) {
		if (error instanceof StoredHistoryReadRefusal) throw error;
		if (error instanceof SqliteReaderVersionError) throw new StoredHistoryReadRefusal("unsupported");
		if (options.signal?.aborted) throw new StoredHistoryReadRefusal("cancelled");
		const failure = error as { code?: string; errcode?: number };
		if (failure?.errcode !== undefined && [5, 6].includes(failure.errcode & 255))
			throw new StoredHistoryReadRefusal("busy");
		if (["ENOENT", "EACCES", "EPERM"].includes(failure?.code ?? "") || failure?.errcode === 14)
			throw new StoredHistoryReadRefusal("unavailable");
		throw new StoredHistoryReadRefusal("invalid-source");
	}
}

type BudgetHead = { version: number; bootstrapLimits: JsonRepresentation<RuntimeLimits> | null };
const BudgetPolicyDoc = defineDoc<BudgetHead>({
	kind: "pakka.budget-policy",
	version: 1,
	scope: "session",
	checkpointWhen: () => true,
	initial: () => ({ version: 0, bootstrapLimits: null }),
});
const BudgetHistoryDoc = defineDocFamily<{ receipt: JsonRepresentation<RuntimeBudgetReceipt> | null }, null>({
	kind: "pakka.budget-history",
	version: 1,
	scope: "session",
	family: true,
	checkpointWhen: () => true,
	initial: () => ({ receipt: null }),
});
const BudgetRequestDoc = defineDocFamily<{ version: number; fingerprint: string }, null>({
	kind: "pakka.budget-request",
	version: 1,
	scope: "session",
	family: true,
	checkpointWhen: () => true,
	initial: () => ({ version: 0, fingerprint: "" }),
});
function validBudgetLimits(value: unknown): value is RuntimeLimits {
	return (
		!!value &&
		typeof value === "object" &&
		!Array.isArray(value) &&
		Object.keys(value).sort().join(",") === "maxAuxiliaryAttempts,maxConversations,maxPrimaryAttempts" &&
		Object.values(value).every((limit) => Number.isSafeInteger(limit) && limit >= 0)
	);
}
/** All admissions count, even when this particular ceiling is disabled. */
function exceedsSessionLimit(used: number, limit: number, additional = 1) {
	return !Number.isSafeInteger(used + additional) || (limit !== 0 && additional > limit - used);
}
function budgetHead(
	state: Readonly<RuntimeRecord>,
	policy: Readonly<BudgetHead> | undefined,
): asserts policy is Readonly<BudgetHead> {
	if (
		!policy ||
		!Number.isSafeInteger(policy.version) ||
		policy.version < 0 ||
		state.policyVersion !== policy.version ||
		!validBudgetLimits(policy.bootstrapLimits)
	)
		throw new Error("Runtime budget policy identity is unavailable");
}
async function recordBudgetChange(
	tx: Tx,
	state: RuntimeRecord,
	policy: BudgetHead,
	input: {
		source: RuntimeBudgetReceipt["source"];
		actorId: string;
		requestId: string;
		reason: string;
		limits: RuntimeLimits;
		addedProfiles: string[];
	},
): Promise<RuntimeBudgetReceipt> {
	budgetHead(state, policy);
	if (policy.version === Number.MAX_SAFE_INTEGER) throw new MutationDenied("Budget policy version exhausted");
	const version = policy.version + 1;
	const row = await tx.doc(BudgetHistoryDoc, String(version), null);
	if (row.receipt !== null) throw new Error("Budget history identity conflict");
	const receipt: RuntimeBudgetReceipt = {
		version,
		source: input.source,
		actorId: input.actorId,
		requestId: input.requestId,
		reason: input.reason,
		at: Date.now(),
		before: { ...state.limits },
		after: { ...input.limits },
		budget: { ...state.budget },
		conversationCount: state.conversationCount,
		addedProfiles: [...input.addedProfiles],
	};
	state.limits = { ...input.limits };
	state.policyVersion = policy.version = version;
	row.receipt = storedJson<JsonRepresentation<RuntimeBudgetReceipt>>(receipt);
	return receipt;
}
interface ManagedState {
	retryAuthority?: RetryCheck;
	retryWake?: (id: ConversationId, delay?: number) => void;
	profiles: Map<string, HostOptions>;
	profileHashes: Record<string, string>;
	cwdRoots: readonly string[];
	selectionRoots: readonly string[];
	profileSelectionRoots: ReadonlyMap<string, string>;
	explicitCwdRoots: boolean;
	contextSources: readonly RuntimeContextSource[];
	agentFacets: readonly AgentFacet[];
	jobTasks: Map<string, { definition: RuntimeJobDefinition; task: ReturnType<typeof backendJobTask> }>;
	modelState: { prepared: boolean; loadFailed: boolean };
	state: Readonly<RuntimeRecord>;
	closed: boolean;
	failure?: string;
	unsubscribe?: () => void;
}
/** Internal pure-command seam. Never exports a Harness, Session, registry or Tx. */
export interface ManagedAdapterPort extends PrimaryWorkPort {
	observeConversation(
		ref: ConversationRef,
		options: ObservationOptions,
	): AsyncIterableIterator<ObservationEvent>;
	closeObservations(): void;
	refreshContextSources(ref: ConversationRef, options: ContextRefreshOptions): Promise<ContextRefreshResult>;
	view(): RuntimeView;
	budgetPolicy(check: () => void): Promise<RuntimeBudgetSnapshot>;
	changeBudget(input: RuntimeBudgetChange, check: () => void): Promise<RuntimeBudgetReceipt>;
	budgetReceipt(
		identity: Pick<RuntimeBudgetChange, "actorId" | "requestId">,
		check: () => void,
	): Promise<RuntimeBudgetReceipt | null>;
	budgetHistory(query: RuntimeBudgetQuery, check: () => void): Promise<RuntimeBudgetPage>;
	profileChoices(): readonly { readonly id: string; readonly model: string; readonly cwd: string }[];
	modelChoices(): Promise<readonly ModelDTO[]>;
	modelCatalogReadiness(): ModelCatalogReadiness;
	prepareModels(): Promise<"ready" | "unavailable">;
	modelAllowed(selection: string): boolean;
	profileOptions(id: string): HostOptions;
	optionsFor(ref: ConversationRef): Promise<HostOptions>;
	admitFacet(
		ref: ConversationRef,
		opts: { readonly facetId: string; readonly admitted: boolean },
		check: () => void,
	): Promise<ConversationRef>;
	configuration(ref: ConversationRef): Promise<ConversationConfiguration>;
	composedProfile(ref: ConversationRef, check: () => void): Promise<ConversationProfileSnapshot>;
	directoryRoots(profiles?: readonly string[]): readonly string[];
	/** Native canonical selection roots fixed at startup, independent of legacy bootstrap spelling. */
	directorySelectionRoots(profiles?: readonly string[]): readonly string[];
	validateReference(ref: ConversationRef): void;
	createConversation(spec: ConversationSpec): Promise<ConversationRef>;
	catalog(options: CatalogOptions): RuntimeCatalog;
	store(options: RuntimeStoreOptions): RuntimeStore;
	records(options: RuntimeRecordsOptions): RuntimeRecords;
	artifactHistory(ref: ConversationRef, strategyId: string, check: () => void): ArtifactHistory;
	historicalWork(options: HistoricalWorkOptions): HistoricalWork;
	readHistoricalEntry(
		ref: ConversationRef,
		input: HistoricalEntryInput,
		check: () => void,
	): Promise<HistoricalEntryContent>;
	jobs(options: RuntimeJobOptions): RuntimeJobs;
	readConversation(
		ref: ConversationRef,
		check: () => void,
		options?: ConversationReadOptions,
	): Promise<ConversationSnapshot>;
	observationRevision(ref: ConversationRef, check: () => void): number;
	prepareHistory(ref: ConversationRef, check: () => void): Promise<void>;
	prepareExecution(ref: ConversationRef, check: () => void): Promise<void>;
	readAssistantText(
		ref: ConversationRef,
		check: () => void,
		request: AssistantTextRequest,
	): AssistantTextResult;
	readTranscript(
		ref: ConversationRef,
		check: () => void,
		request: TranscriptRequest,
		signal?: AbortSignal,
	): Promise<TranscriptResult>;
	previewConversation(
		ref: ConversationRef,
		check: () => void,
		options?: ConversationPreviewOptions,
	): Promise<ConversationSnapshot>;
	readContent(
		ref: ConversationRef,
		reference: ConversationContentReference,
		range: ConversationContentRange,
		check: () => void,
	): Promise<ConversationContentChunk>;
	writeDisplay(ref: ConversationRef, input: DisplayWrite, check: () => void): Promise<DisplayReceipt>;
	attach(
		ref: ConversationRef,
		notify: (notice: Notice) => void,
		control: AdapterControl,
	): Promise<DurableAdapter>;
	waitForIdle(): Promise<void>;
	close(): Promise<void>;
}
function prepareAgentFacets(
	value: readonly AgentFacet[] | undefined,
	profiles: ReadonlyMap<string, HostOptions>,
): readonly AgentFacet[] {
	if (value === undefined) return Object.freeze([]);
	if (!Array.isArray(value) || value.length > 64) throw Error("Invalid finite Agent facets");
	const ids = new Set<string>();
	for (const facet of value) {
		const { definition } = agentFacetSource(facet);
		if (ids.has(definition.id) || definition.profiles.some((id) => !profiles.has(id)))
			throw Error("Duplicate or unapproved Agent facet profile");
		ids.add(definition.id);
	}
	for (const [id, options] of profiles) {
		const names = new Set<string>(options.execution?.tools ?? []);
		const tools = [
			...(options.tools ?? []),
			...value
				.filter((facet) => facet.profiles.includes(id))
				.flatMap((facet) => agentFacetSource(facet).definition.tools),
		];
		for (const tool of tools) {
			if (names.has(tool.name)) throw Error("Approved Agent tool collision");
			names.add(tool.name);
		}
	}
	return Object.freeze([...value]);
}
function prepareContextSources(
	value: unknown,
	profiles: ReadonlyMap<string, HostOptions>,
): readonly RuntimeContextSource[] {
	if (value === undefined) return Object.freeze([]);
	if (!Array.isArray(value) || value.length > 16) throw new Error("Invalid finite context sources");
	const ids = new Set<string>();
	return Object.freeze(
		value.map((source: unknown) => {
			if (!source || typeof source !== "object" || Array.isArray(source))
				throw new Error("Invalid context source");
			const row = source as Record<string, unknown>;
			if (
				Object.keys(row).some(
					(key) => !["id", "version", "profiles", "render", "skillIds", "placement", "refresh"].includes(key),
				) ||
				(row.skillIds !== undefined && typeof row.skillIds !== "function") ||
				(row.placement !== undefined &&
					row.placement !== "durable-prefix" &&
					row.placement !== "ephemeral-tail") ||
				(row.refresh !== undefined && row.refresh !== "per-request" && row.refresh !== "explicit") ||
				typeof row.id !== "string" ||
				!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(row.id) ||
				ids.has(row.id) ||
				!Number.isSafeInteger(row.version) ||
				Number(row.version) < 1 ||
				typeof row.render !== "function" ||
				!Array.isArray(row.profiles) ||
				!row.profiles.length ||
				row.profiles.length > 64 ||
				row.profiles.some((id) => typeof id !== "string" || !profiles.has(id)) ||
				new Set(row.profiles).size !== row.profiles.length
			)
				throw new Error("Invalid context source identity, profile selection or renderer");
			ids.add(row.id);
			// The callback slot is host code; data and registry membership are copied before storage opens.
			const render = row.render;
			return Object.freeze({
				id: row.id,
				version: Number(row.version),
				profiles: Object.freeze([...row.profiles]),
				render: (input: Parameters<RuntimeContextSource["render"]>[0]) => render(input),
				...(row.skillIds ? { skillIds: row.skillIds as NonNullable<RuntimeContextSource["skillIds"]> } : {}),
				...(row.placement ? { placement: row.placement as RuntimeContextSource["placement"] } : {}),
				...(row.refresh ? { refresh: row.refresh as RuntimeContextSource["refresh"] } : {}),
			});
		}),
	);
}
function approvedDirectory(
	value: unknown,
	roots?: readonly string[],
	canonicalize: (path: string) => string = realpathSync.native,
): string {
	if (typeof value !== "string" || !isAbsolute(value) || value.length > 8192 || /[\x00-\x1f\x7f]/.test(value))
		throw new MutationDenied("Unapproved working directory");
	try {
		const path = canonicalize(value);
		if (
			!statSync(path).isDirectory() ||
			(roots &&
				!roots.some((root) => {
					const inside = relative(root, path);
					return inside === "" || (!inside.startsWith("..") && !isAbsolute(inside));
				}))
		)
			throw new Error("outside");
		return path;
	} catch {
		throw new MutationDenied("Unapproved working directory");
	}
}
function prepareExecution(
	configuration: ExecutionConfiguration | undefined,
	tools: HostOptions["tools"],
): ExecutionConfiguration | undefined {
	if (configuration === undefined) return undefined;
	if (!configuration || !validKey(configuration.id) || typeof configuration.open !== "function")
		throw new Error("Invalid execution configuration");
	const selected = configuration.tools ?? [];
	if (
		!Array.isArray(selected) ||
		selected.some((name) => !["read", "write", "edit", "bash", "powershell"].includes(name)) ||
		new Set(selected).size !== selected.length ||
		selected.some((name) => tools?.some((tool) => tool.name === name))
	)
		throw new Error("Invalid or duplicate execution native tool selection");
	const programs = configuration.powershellPrograms;
	if (
		programs !== undefined &&
		(!Array.isArray(programs) ||
			!programs.length ||
			programs.some(
				(program) =>
					typeof program !== "string" || !program || program.length > 8192 || /[\x00-\x1f\x7f]/.test(program),
			))
	)
		throw new Error("Invalid execution PowerShell programs");
	return Object.freeze({
		id: configuration.id,
		open: configuration.open,
		tools: Object.freeze([...selected]),
		...(programs ? { powershellPrograms: Object.freeze([...programs]) } : {}),
	});
}
function executionFingerprint(configuration?: ExecutionConfiguration): string | undefined {
	return configuration
		? hash([configuration.id, configuration.tools ?? [], configuration.powershellPrograms ?? null])
		: undefined;
}
function profileHash(
	options: HostOptions,
	contextSources: readonly RuntimeContextSource[],
	profileId: string,
	agentFacets: readonly AgentFacet[],
): string {
	const selected = contextSources.filter((source) => source.profiles.includes(profileId));
	const contributions = agentFacets
		.filter((facet) => facet.profiles.includes(profileId))
		.map((facet) => {
			const { definition } = agentFacetSource(facet);
			return {
				id: definition.id,
				version: definition.version,
				instructions: definition.instructions ?? "",
				tools: definition.tools.map(({ name, description, parameters }) => ({
					name,
					description,
					parameters,
				})),
			};
		});
	return hash({
		...(options.models ? { modelAccess: "native-v1" } : { endpoint: options.endpoint, model: options.model }),
		cwd: resolve(options.cwd),
		systemPrompt: options.systemPrompt ?? "",
		...(selected.length ? { contextSources: selected.map(({ id, version }) => ({ id, version })) } : {}),
		...(contributions.length ? { agentFacets: contributions } : {}),
		...(options.execution ? { execution: executionFingerprint(options.execution) } : {}),
		tools: (options.tools ?? []).map(({ name, description, parameters }) => ({
			name,
			description,
			parameters,
		})),
		inference: {
			models: (options.inference?.models ?? []).map(({ apiKey: _key, headers: _headers, ...model }) => model),
			policies: options.inference?.policies ?? [],
		},
	});
}
function profileOptions(options: HostOptions, profile?: ConversationProfile): HostOptions {
	let cwd = options.cwd;
	if (profile?.cwd !== undefined) {
		if (
			typeof profile.cwd !== "string" ||
			!profile.cwd ||
			profile.cwd.length > 8192 ||
			/[\x00-\x1f\x7f]/.test(profile.cwd) ||
			!isAbsolute(profile.cwd)
		)
			throw new Error("Invalid approved profile cwd");
		try {
			cwd = realpathSync(profile.cwd);
			if (!statSync(cwd).isDirectory()) throw new Error("Not a directory");
		} catch {
			throw new Error("Approved profile cwd must be an existing directory");
		}
	}
	const model = profile?.model === undefined ? options.model : profile.model;
	if (
		profile?.model !== undefined &&
		(typeof model !== "string" ||
			!model ||
			model.length > 256 ||
			model.trim() !== model ||
			/[\x00-\x1f\x7f]/.test(model))
	)
		throw new Error("Invalid bootstrap profile model identifier");
	const rawCodemode = profile?.codemode ?? options.codemode;
	let codemode: HostOptions["codemode"];
	if (rawCodemode !== undefined) {
		if (
			!rawCodemode ||
			typeof rawCodemode !== "object" ||
			Array.isArray(rawCodemode) ||
			Object.keys(rawCodemode).some((k) => k !== "enabled" && k !== "inlineBudget") ||
			typeof rawCodemode.enabled !== "boolean" ||
			(rawCodemode.inlineBudget !== undefined &&
				(!Number.isSafeInteger(rawCodemode.inlineBudget) ||
					rawCodemode.inlineBudget < 100 ||
					rawCodemode.inlineBudget > 65536))
		)
			throw new Error("Invalid codemode configuration");
		codemode = Object.freeze({
			enabled: rawCodemode.enabled,
			...(rawCodemode.inlineBudget !== undefined ? { inlineBudget: rawCodemode.inlineBudget } : {}),
		});
	}
	return Object.freeze({
		...options,
		cwd,
		model,
		thinkingLevel: profile?.thinkingLevel ?? options.thinkingLevel,
		execution: prepareExecution(profile?.execution ?? options.execution, profile?.tools ?? options.tools),
		systemPrompt: profile?.systemPrompt ?? options.systemPrompt,
		...(codemode ? { codemode } : {}),
		tools: (profile?.tools ?? options.tools)?.map((tool) => {
			validateToolDeclarationFields(tool);
			return Object.freeze({
				...tool,
				parameters: copy(tool.parameters),
				...(tool.structuredOutputSchema ? { structuredOutputSchema: copy(tool.structuredOutputSchema) } : {}),
				...(tool.outputLimits ? { outputLimits: Object.freeze({ ...tool.outputLimits }) } : {}),
				...(tool.callers ? { callers: Object.freeze([...tool.callers]) } : {}),
			});
		}),
	});
}

function sortedProfileRecord(input: Readonly<Record<string, string>>): Record<string, string> {
	return Object.fromEntries(Object.entries(input).sort(([a], [b]) => a.localeCompare(b)));
}

function buildApprovalInput(
	profiles: ReadonlyMap<string, HostOptions>,
	contextSources: readonly RuntimeContextSource[],
	agentFacets: readonly AgentFacet[],
	explicitCwdRoots: readonly string[] | null,
	effectiveCwdRoots: readonly string[],
): ProfileApprovalBuildInput {
	const map = new Map<
		string,
		ProfileApprovalBuildInput["profiles"] extends ReadonlyMap<string, infer V> ? V : never
	>();
	for (const [id, profile] of profiles) {
		const selectedSources = contextSources
			.filter((source) => source.profiles.includes(id))
			.map((source) => ({
				id: source.id,
				version: source.version,
				placement: source.placement,
				refresh: source.refresh,
			}));
		const selectedFacets = agentFacets
			.filter((facet) => facet.profiles.includes(id))
			.map((facet) => {
				const { definition } = agentFacetSource(facet);
				return {
					id: definition.id,
					version: definition.version,
					instructions: definition.instructions,
					defaultAdmission: definition.defaultAdmission,
					namespace: definition.namespace,
					tools: definition.tools.map((tool) => ({
						name: tool.name,
						description: tool.description,
						parameters: tool.parameters,
						callers: tool.callers,
						replay: tool.replay,
						deferred: tool.deferred,
						structuredOutputSchema: tool.structuredOutputSchema,
						outputLimits: tool.outputLimits as Record<string, unknown> | undefined,
					})),
				};
			});
		map.set(id, {
			cwd: profile.cwd,
			executionFingerprint: executionFingerprint(profile.execution),
			hasNativeModels: Boolean(profile.models),
			endpoint: profile.endpoint,
			model: profile.model,
			systemPrompt: profile.systemPrompt,
			inferenceModels: (profile.inference?.models ?? []).map(({ apiKey: _k, headers: _h, ...m }) => m),
			inferencePolicies: (profile.inference?.policies ?? []) as unknown as Record<string, unknown>[],
			inferenceConfiguredPolicies: (profile.inference?.configured?.policies ?? []) as unknown as Record<
				string,
				unknown
			>[],
			tools: (profile.tools ?? []).map((tool) => ({
				name: tool.name,
				description: tool.description,
				parameters: tool.parameters,
				callers: tool.callers,
				replay: tool.replay,
				deferred: tool.deferred,
				structuredOutputSchema: tool.structuredOutputSchema,
				outputLimits: tool.outputLimits as Record<string, unknown> | undefined,
			})),
			agentFacets: selectedFacets,
			contextSources: selectedSources,
			codemodeEnabled: profile.codemode?.enabled === true,
			codemodeTempDiskWrite:
				profile.codemode?.enabled === true &&
				Boolean(profile.execution?.tools?.some((t) => ["write", "edit", "bash", "powershell"].includes(t))),
		});
	}
	return { explicitCwdRoots, effectiveCwdRoots, profiles: map };
}

function resolveRuntimeApproval(
	baseOptions: HostOptions,
	managedOptions?: Pick<
		RuntimeOptions,
		"limits" | "profiles" | "cwdRoots" | "contextSources" | "agentFacets"
	>,
) {
	const profiles = new Map<string, HostOptions>([["default", profileOptions(baseOptions)]]);
	const options = profiles.get("default")!;
	if (managedOptions) {
		if (managedOptions.limits !== undefined && !validBudgetLimits(managedOptions.limits))
			throw new Error("Invalid Session budget limits");
		for (const profile of managedOptions.profiles ?? []) {
			if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(profile.id) || profiles.has(profile.id))
				throw new Error("Invalid/duplicate runtime profile");
			profiles.set(profile.id, profileOptions(options, profile));
		}
	}
	const contextSources = prepareContextSources(managedOptions?.contextSources, profiles);
	const agentFacets = prepareAgentFacets(managedOptions?.agentFacets, profiles);
	if (
		managedOptions?.cwdRoots !== undefined &&
		(!Array.isArray(managedOptions.cwdRoots) ||
			!managedOptions.cwdRoots.length ||
			managedOptions.cwdRoots.length > 64)
	)
		throw new Error("Invalid approved directory roots");
	const cwdRoots = [
		...new Set(
			(managedOptions?.cwdRoots ?? [...profiles.values()].map((profile) => profile.cwd)).map((path) =>
				approvedDirectory(path, undefined, realpathSync),
			),
		),
	];
	const explicitCwdRoots =
		managedOptions?.cwdRoots !== undefined
			? [...new Set(managedOptions.cwdRoots.map((path) => approvedDirectory(path, undefined, realpathSync)))]
			: null;
	const selectionRoots = [...new Set(cwdRoots.map((root) => approvedDirectory(root)))];
	const profileSelectionRoots = new Map(
		[...profiles].map(([id, profile]) => [id, approvedDirectory(profile.cwd, selectionRoots)]),
	);
	const approvedHashes = Object.fromEntries(
		[...profiles].map(([id, profile]) => [id, profileHash(profile, contextSources, id, agentFacets)]),
	);
	if (managedOptions?.cwdRoots !== undefined) approvedHashes["@cwdRoots"] = hash(cwdRoots);
	const approvalInput = buildApprovalInput(profiles, contextSources, agentFacets, explicitCwdRoots, cwdRoots);
	const approvalDescriptor = buildProfileApprovalDescriptor(approvalInput);
	const declarationDigest = computeDeclarationDigest(approvalInput);
	return {
		options,
		profiles,
		contextSources,
		agentFacets,
		cwdRoots,
		explicitCwdRoots,
		selectionRoots,
		profileSelectionRoots,
		approvedHashes,
		approvalDescriptor,
		declarationDigest,
	};
}

function evaluateRuntimeReopen(runtime: RuntimeRecord, resolved: ReturnType<typeof resolveRuntimeApproval>) {
	return evaluateManagedReopen({
		storedProfiles: runtime.profiles,
		storedDescriptor: runtime.approvalDescriptor as unknown as ProfileApprovalDescriptor | undefined,
		storedDeclarationDigest: runtime.declarationDigest,
		inUseProfiles: new Set(Object.values(runtime.resources).map((ref) => ref.profile)),
		currentLegacyHashes: resolved.approvedHashes,
		currentDescriptor: resolved.approvalDescriptor,
		currentDeclarationDigest: resolved.declarationDigest,
	});
}

// Both the offline plan and live attachment must accept the same saved identity.
// Approval of a new endpoint does not rewrite an existing Conversation's provider.
function acceptsStoredModel(
	profile: HostOptions,
	profiles: ReadonlyMap<string, HostOptions>,
	model: { provider: string; modelId: string } | null | undefined,
) {
	return (
		!!profile.models ||
		(!!model &&
			model.provider === "pakka-provider-" + hash(profile.endpoint).slice(0, 12) &&
			[...profiles.values()].some((row) => row.model === model.modelId))
	);
}

function conversationDirectory(cwd: unknown, selected: unknown, roots: readonly string[]) {
	return approvedDirectory(cwd, selected === cwd ? undefined : roots);
}

type BlockedBinding = RuntimeProfileMigrationResult["blockedConversations"][number];

/** Read-only pre-open inspection: zero database writes, zero task recovery, zero writer claim. */
async function inspectStorageReadOnly(
	storageDir: string,
	target?: ReturnType<typeof resolveRuntimeApproval>,
) {
	const dbFile = toNamespacedPath(join(storageDir, SQLITE_DESCRIPTION.file));
	const reader = await openNodeSqliteReader(dbFile);
	let runtime: RuntimeRecord | undefined;
	let pendingRecords = 0;
	const blockedConversations: BlockedBinding[] = [];
	try {
		await reader.snapshot(async (read) => {
			runtime = await readRuntimeRecord(read);
			const recMeta = await read.findDocument(
				{ kind: RecordWorkDoc.definition.kind, scope: { kind: "session" } },
				"current",
				BACKGROUND_CONTEXT,
			);
			if (recMeta) {
				const recSaved = await read.document(recMeta.id, "current", BACKGROUND_CONTEXT);
				const items = (recSaved?.value as { items?: Record<string, unknown> } | undefined)?.items;
				pendingRecords = items && typeof items === "object" ? Object.keys(items).length : 0;
			}
			if (!runtime || !target) return;
			for (const [key, ref] of Object.entries(runtime.resources)) {
				const profile = target.profiles.get(ref.profile);
				let currentModel = "";
				let reason: BlockedBinding["reason"] | undefined;
				try {
					const scope = { kind: "conversation" as const, conversationId: conversationId(ref.conversationId) };
					const readCurrent = async (kind: string) => {
						const doc = await read.findDocument({ kind, scope }, "current", BACKGROUND_CONTEXT);
						if (!doc) return;
						const saved = await read.document(doc.id, "current", BACKGROUND_CONTEXT);
						if (!saved) throw Error("Missing current document");
						return saved.value as Record<string, unknown>;
					};
					const agent = await readCurrent(AgentDoc.definition.kind);
					const directory = await readCurrent(ConversationDirectoryDoc.definition.kind);
					if (!profile || !agent) throw Error("Missing stored binding");
					const model = agent.model as { provider: string; modelId: string } | null;
					if (model != null) {
						if (typeof model.provider !== "string" || typeof model.modelId !== "string")
							throw Error("Invalid stored model");
						currentModel = model.provider + "/" + model.modelId;
					}
					if (!acceptsStoredModel(profile, target.profiles, model)) reason = "model";
					else {
						try {
							conversationDirectory(agent.cwd, directory?.cwd, target.selectionRoots);
						} catch {
							reason = "directory";
						}
					}
				} catch {
					reason = "unverified";
				}
				if (reason)
					blockedConversations.push({
						key,
						conversationId: ref.conversationId,
						profile: ref.profile,
						currentModel,
						reason,
					});
			}
			blockedConversations.sort((a, b) => a.key.localeCompare(b.key));
		}, BACKGROUND_CONTEXT);
	} finally {
		await reader.close(BACKGROUND_CONTEXT);
	}

	let pendingTasks = 0;
	let queuedInputs = 0;
	const roDb = new DatabaseSync(dbFile, { readOnly: true });
	try {
		const taskRow = roDb.prepare("SELECT COUNT(*) AS n FROM tasks WHERE status != 'terminal'").get() as
			| { n?: number }
			| undefined;
		pendingTasks = Number(taskRow?.n ?? 0);
		const subRow = roDb
			.prepare("SELECT COUNT(*) AS n FROM submissions WHERE status IN ('queued', 'placed')")
			.get() as { n?: number } | undefined;
		queuedInputs = Number(subRow?.n ?? 0);
	} finally {
		roDb.close();
	}
	return { runtime, pendingTasks, queuedInputs, pendingRecords, blockedConversations };
}

/** Explicit offline read-only preview and exclusive-writer migration for stored RuntimeDoc approvals. */
export async function migrateRuntimeProfiles(
	options: RuntimeProfileMigrationOptions,
): Promise<RuntimeProfileMigrationResult> {
	if (!options.expectedSessionId || typeof options.expectedSessionId !== "string")
		throw new Error("Maintenance Session identity mismatch");
	if (options.confirmDigest !== undefined && !/^[a-f0-9]{64}$/.test(options.confirmDigest))
		throw new Error("Runtime profile migration digest mismatch; re-preview before confirming");
	const resolved = resolveRuntimeApproval(options.runtime, options.runtime);
	const target = sortedProfileRecord(resolved.approvedHashes);
	const storageDir = realpathSync(options.storageDir);
	if (resolve(options.storageDir) !== storageDir || !lstatSync(storageDir).isDirectory())
		throw new Error("Maintenance physical storage identity mismatch");
	await probeExistingStorage(storageDir);

	// Verify provenance.json (root provenance identity is never migrated).
	const provenance = JSON.parse(
		await readFile(join(storageDir, "provenance.json"), "utf8"),
	) as ProvenanceData;
	if (
		provenance.sessionId !== options.expectedSessionId ||
		typeof provenance.cwd !== "string" ||
		!isAbsolute(provenance.cwd) ||
		resolve(provenance.cwd) !== resolve(resolved.options.cwd)
	)
		throw new Error("Reopen must match cwd and session provenance");
	if (provenance.execution !== executionFingerprint(resolved.options.execution))
		throw new Error("Reopen execution configuration mismatch");

	const buildPlan = (
		runtime: RuntimeRecord,
		blockedConversations: readonly BlockedBinding[],
		counts: { readonly pendingTasks: number; readonly queuedInputs: number; readonly pendingRecords: number },
	) => {
		if (runtime.sessionId !== options.expectedSessionId || !Object.hasOwn(runtime.profiles, "default"))
			throw new Error("Maintenance Session identity mismatch");
		const current = sortedProfileRecord(runtime.profiles);
		const inUse = new Set(Object.values(runtime.resources).map((ref) => ref.profile));
		const currentApproval = copy(
			(runtime.approvalDescriptor as unknown as ProfileApprovalDescriptor | undefined) ?? null,
		);
		const targetApproval = copy(resolved.approvalDescriptor);
		const legacyUnprovable = !currentApproval;
		if (currentApproval && currentApproval.schema !== 1)
			throw new Error("Unsupported stored ProfileApprovalDescriptor schema");
		const compatible = evaluateRuntimeReopen(runtime, resolved).ok;
		const keys = [...new Set([...Object.keys(current), ...Object.keys(target)])].sort((a, b) =>
			a.localeCompare(b),
		);
		const changes: RuntimeProfileChange[] = [];
		for (const profile of keys) {
			const previous = Object.hasOwn(current, profile) ? current[profile]! : null;
			const next = Object.hasOwn(target, profile) ? target[profile]! : null;
			// The compatibility hash omits e.g. placement and refresh. Compare the actual grant too.
			if (previous === next) {
				if (profile === "@cwdRoots") continue;
				if (
					currentApproval &&
					stableDigest(currentApproval.profiles[profile] ?? null) ===
						stableDigest(targetApproval.profiles[profile] ?? null)
				)
					continue;
			}
			const kind = previous === null ? "added" : next === null ? "removed" : "changed";
			changes.push({
				profile,
				kind,
				previous,
				next,
				inUse: inUse.has(profile),
				...(legacyUnprovable ? { legacyUnprovable: true } : {}),
			});
		}
		if (changes.some((change) => change.kind === "removed" && (change.profile === "default" || change.inUse)))
			throw new Error("Cannot migrate runtime profiles: existing Conversation references removed profile");
		const descriptorChanged =
			!runtime.approvalDescriptor ||
			stableDigest(runtime.approvalDescriptor) !== stableDigest(resolved.approvalDescriptor) ||
			runtime.declarationDigest !== resolved.declarationDigest;
		const digest = stableDigest({
			schema: 3,
			sessionId: runtime.sessionId,
			current,
			target,
			currentApproval,
			targetApproval,
			currentDeclarationDigest: runtime.declarationDigest ?? null,
			approvalRevision: runtime.evolutionAudit?.at(-1)?.seq ?? 0,
			changes,
			legacyUnprovable,
			declarationDigest: resolved.declarationDigest,
			blockedConversations,
		});
		return {
			current,
			currentApproval,
			targetApproval,
			changes,
			legacyUnprovable,
			blockedConversations,
			descriptorChanged,
			compatible,
			digest,
			counts,
		};
	};

	// Preview path: strictly read-only, zero writer claim, zero SQLite recovery writes.
	if (options.confirmDigest === undefined) {
		const inspected = await inspectStorageReadOnly(storageDir, resolved);
		if (!inspected.runtime) throw new Error("Single-Host storage does not support offline profile migration");
		const plan = buildPlan(inspected.runtime, inspected.blockedConversations, inspected);
		const status: RuntimeProfileMigrationResult["status"] =
			plan.changes.length === 0 && !plan.descriptorChanged ? "unchanged" : "preview";
		return Object.freeze({
			status,
			sessionId: inspected.runtime.sessionId,
			reopen: plan.blockedConversations.length
				? "blocked"
				: plan.compatible
					? "compatible"
					: "approval-required",
			storageDir,
			digest: plan.digest,
			current: plan.current,
			currentApproval: plan.currentApproval,
			targetApproval: plan.targetApproval,
			target,
			changes: Object.freeze(plan.changes.map((c) => Object.freeze(c))),
			legacyUnprovable: plan.legacyUnprovable,
			blockedConversations: Object.freeze(plan.blockedConversations.map((b) => Object.freeze(b))),
			pendingTasks: plan.counts.pendingTasks,
			queuedInputs: plan.counts.queuedInputs,
			pendingRecords: plan.counts.pendingRecords,
		});
	}

	// Confirm path: acquire exclusive writer claim, re-verify snapshot, model rebindability, and pending work gate.
	const release = await claimWriter(storageDir, true);
	let owner: OwnedSqlite | undefined;
	let session: ReturnType<typeof createSession> | undefined;
	let handleClosed = false;
	try {
		// Re-inspect read-only under exclusive writer claim before opening writable storage.
		const preCheck = await inspectStorageReadOnly(storageDir, resolved);
		if (!preCheck.runtime) throw new Error("Single-Host storage does not support offline profile migration");
		const prePlan = buildPlan(preCheck.runtime, preCheck.blockedConversations, preCheck);
		if (options.confirmDigest !== prePlan.digest)
			throw new Error("Runtime profile migration digest mismatch; re-preview before confirming");
		if (prePlan.blockedConversations.length > 0)
			throw new Error(
				"Cannot migrate runtime profiles: existing Conversation has no remaining approved source, working directory or verified binding",
			);
		const totalPending =
			prePlan.counts.pendingTasks + prePlan.counts.queuedInputs + prePlan.counts.pendingRecords;
		if (totalPending > 0 && !options.allowPendingWork)
			throw new Error("Cannot migrate runtime profiles while pending work remains");

		const storage = await openPersistentStorage(storageDir, true, (value) => {
			owner = value;
		});
		session = createSession(storage, { documentRetentionMs: 0 });
		const kernel = session;
		let status: RuntimeProfileMigrationResult["status"] = "unchanged";
		if (prePlan.changes.length > 0 || prePlan.descriptorChanged) {
			await kernel.commit(async (tx) => {
				const state = await tx.doc(RuntimeDoc);
				state.profiles = { ...target };
				state.approvalDescriptor =
					resolved.approvalDescriptor as unknown as JsonRepresentation<ProfileApprovalDescriptor>;
				const prevDecl = state.declarationDigest ?? null;
				state.declarationDigest = resolved.declarationDigest;
				const audit = state.evolutionAudit ? [...state.evolutionAudit] : [];
				audit.push({
					seq: audit.length + 1,
					at: new Date().toISOString(),
					kind: "profile-migrated",
					previousDeclarationDigest: prevDecl,
					nextDeclarationDigest: resolved.declarationDigest,
					addedProfiles: prePlan.changes.filter((c) => c.kind === "added").map((c) => c.profile),
				} as unknown as JsonRepresentation<RuntimeEvolutionAuditEntry>);
				state.evolutionAudit = audit;
			}, BACKGROUND_CONTEXT);
			status = "migrated";
		}
		await session.close(BACKGROUND_CONTEXT);
		session = undefined;
		owner = undefined;
		handleClosed = true;
		return Object.freeze({
			status,
			sessionId: preCheck.runtime.sessionId,
			reopen: "compatible" as const,
			storageDir,
			digest: prePlan.digest,
			current: prePlan.current,
			currentApproval: prePlan.currentApproval,
			targetApproval: prePlan.targetApproval,
			target,
			changes: Object.freeze(prePlan.changes.map((c) => Object.freeze(c))),
			legacyUnprovable: prePlan.legacyUnprovable,
			blockedConversations: Object.freeze(prePlan.blockedConversations.map((b) => Object.freeze(b))),
			pendingTasks: prePlan.counts.pendingTasks,
			queuedInputs: prePlan.counts.queuedInputs,
			pendingRecords: prePlan.counts.pendingRecords,
		});
	} finally {
		if (session) {
			try {
				await session.close(BACKGROUND_CONTEXT);
				handleClosed = true;
			} catch {
				handleClosed = false;
			}
		} else if (owner) {
			try {
				await owner.close();
				handleClosed = true;
			} catch {
				handleClosed = false;
			}
		} else {
			handleClosed = true;
		}
		if (handleClosed) await release();
	}
}
function productStorageHeld(dataDir: string): boolean {
	return (
		existsSync(join(dirname(dataDir), basename(dataDir) + ".pakka-maintenance.json")) ||
		existsSync(join(dataDir, "pakka-product-maintenance.json")) ||
		existsSync(join(dataDir, "pakka-restored-hold.json"))
	);
}
async function claimWriter(storageDir: string, offline = false) {
	const held = () =>
		existsSync(join(storageDir, "pakka-maintenance.json")) ||
		(!offline && [storageDir, dirname(storageDir), dirname(dirname(storageDir))].some(productStorageHeld));
	const path = join(storageDir, "pakka-writer.json"),
		nonce = randomUUID();
	if (held()) throw new Error("Pakka storage maintenance is locked");
	let descriptor;
	try {
		descriptor = await open(path, "wx");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "EEXIST")
			throw new Error("Pakka storage writer is locked; no implicit stale-claim recovery");
		throw error;
	}
	const published = JSON.stringify({ schema: "pakka.writer.v1", pid: process.pid, nonce }) + "\n";
	try {
		await descriptor.writeFile(published);
		await descriptor.sync();
	} finally {
		await descriptor.close();
	}
	let released = false;
	const release = async () => {
		if (released) return;
		let current: string;
		try {
			current = await readFile(path, "utf8");
		} catch (error) {
			throw new Error("Pakka writer claim is unknown; release refused", { cause: error });
		}
		const stat = lstatSync(path);
		if (current !== published || !stat.isFile() || stat.nlink !== 1)
			throw new Error("Pakka writer claim changed; release refused");
		await unlink(path);
		released = true;
	};
	// Maintenance may start while the exclusive file creation is queued.
	// Recheck before any database is opened, then release only our own claim.
	if (held()) {
		await release();
		throw new Error("Pakka storage maintenance is locked");
	}
	return Object.assign(release, {
		verify() {
			const stat = lstatSync(path);
			if (
				released ||
				held() ||
				!stat.isFile() ||
				stat.nlink !== 1 ||
				readFileSync(path, "utf8") !== published
			)
				throw Error("Managed writer ownership changed");
		},
	});
}
class MutationDenied extends Error {}
const storeConflict = Symbol.for("@pakka/agent.runtime-store.version-conflict.v1");
class RuntimeStoreConflict extends MutationDenied {
	readonly [storeConflict] = true;
}
/** Only a failed expected-version check, before any coordinator mutation.
 * The brand also works when the caller has its own copy of the public SDK. */
export function isRuntimeStoreConflict(error: unknown): boolean {
	return error instanceof Error && storeConflict in error && error[storeConflict] === true;
}
/** This configuration attempt was refused before commit. Any earlier request retains its own receipt. */
export class ConfigurationChangeRefusedError extends MutationDenied {
	constructor(message: string) {
		super(message);
		this.name = "ConfigurationChangeRefusedError";
	}
}
/** Redacted refusal when the host's model catalog is unavailable; never discloses paths, config or credentials. */
export class ModelCatalogUnavailableError extends Error {
	constructor() {
		super("Model catalog unavailable");
		this.name = "ModelCatalogUnavailableError";
	}
}
/** A records request was rejected without committing effects. */
export class RecordsRequestRefusedError extends MutationDenied {
	readonly code: "invalid" | "conflict" | "capacity" | "denied";
	constructor(code: "invalid" | "conflict" | "capacity" | "denied", message: string) {
		super(message);
		this.code = code;
		this.name = "RecordsRequestRefusedError";
	}
}
/** The commit is durable, but current authority cannot publish its result. Reconcile the original request. */
export class RecordsPublicationError extends Error {
	constructor() {
		super("Records commit is durable but publication authority ended; reconcile original request");
		this.name = "RecordsPublicationError";
	}
}
/** This budget attempt was rejected before commit; any prior request still has its own receipt. */
export class BudgetChangeRefusedError extends MutationDenied {
	readonly code: "INVALID_REQUEST" | "CONFLICT";
	constructor(code: "INVALID_REQUEST" | "CONFLICT", message: string) {
		super(message);
		this.name = "BudgetChangeRefusedError";
		this.code = code;
	}
}
class JournalConflict extends MutationDenied {
	readonly version: number;
	constructor(version: number) {
		super("Artifact version conflict");
		this.version = version;
	}
}
type JournalHead = { version: number; checksum: string };
type JournalBatch = {
	key: string;
	version: number;
	transactionId: string;
	previous: string;
	checksum: string;
	records: JsonRepresentation<JsonValue[]>;
};
const JournalIndexDoc = defineDoc<{ heads: Record<string, JournalHead> }>({
	kind: "pakka.strategy-journals",
	version: 1,
	scope: "session",
	checkpointWhen: () => true,
	initial: () => ({ heads: {} }),
});
const JournalHeadDoc = defineDocFamily<JournalHead, null>({
	kind: "pakka.strategy-head",
	version: 1,
	scope: "session",
	family: true,
	checkpointWhen: () => true,
	initial: () => ({ version: 0, checksum: "" }),
});
const JournalBatchDoc = defineDocFamily<JournalBatch, null>({
	kind: "pakka.strategy-batch",
	version: 1,
	scope: "session",
	family: true,
	checkpointWhen: () => true,
	initial: () => ({ key: "", version: 0, transactionId: "", previous: "", checksum: "", records: [] }),
});
const JournalReceiptDoc = defineDocFamily<{ version: number; fingerprint: string }, null>({
	kind: "pakka.strategy-receipt",
	version: 1,
	scope: "session",
	family: true,
	checkpointWhen: () => true,
	initial: () => ({ version: 0, fingerprint: "" }),
});
const SourceWorkIndexDoc = defineDoc<{ active: Record<string, string[]> }>({
	kind: "pakka.source-work-index",
	version: 1,
	scope: "session",
	checkpointWhen: () => true,
	initial: () => ({ active: {} }),
});
const SourceWorkDoc = defineDocFamily<{ state: JsonRepresentation<StoredSourceWork> | null }, null>({
	kind: "pakka.source-work",
	version: 1,
	scope: "session",
	family: true,
	checkpointWhen: () => true,
	initial: () => ({ state: null }),
});

/** This attempted input created no admission; any original receipt remains authoritative. */
export class ConversationUnavailableError extends MutationDenied {
	constructor() {
		super("Recipient not ready");
		this.name = "ConversationUnavailableError";
	}
}
type StoredMember = JsonRepresentation<CatalogMember>;
type StoredDelivery = {
	id: string;
	spec: JsonRepresentation<CatalogDeliverySpec>;
	fingerprint: string;
	submissionId: number;
	/** Optional on legacy v1 records; observation must not invent a time. */
	at?: number;
};
type CatalogIndex = {
	order: number;
	latest: string | null;
	recipients: Record<string, string>;
	pending: Record<string, string[]>;
};
type CatalogRecord = {
	version: number;
	options: { namespace: string; maxDeliveries?: number; maxPending: number };
	members: Record<string, StoredMember>;
	/** Present only in v1 data awaiting transactional extraction. */
	deliveries?: Record<string, StoredDelivery>;
	index?: CatalogIndex;
};
const CatalogDoc = defineDocFamily<CatalogRecord, JsonRepresentation<CatalogOptions>>({
	kind: "pakka.catalog",
	version: 2,
	checkpointWhen: () => true,
	scope: "session",
	family: true,
	initial: (options) => ({
		version: 0,
		options: { namespace: options.namespace, maxPending: options.maxPending },
		members: {},
		index: { order: 0, latest: null, recipients: {}, pending: {} },
	}),
	migrate: (value, fromVersion) => {
		if (fromVersion !== 1 || !value.deliveries || value.index !== undefined)
			throw new Error("Invalid legacy catalog layout");
		return storedJson<CatalogRecord>(value);
	},
});
const CatalogConfigurationDoc = defineDocFamily<
	{
		namespace: string;
		receipt: JsonRepresentation<CatalogConfigurationReceipt> | null;
	},
	null
>({
	kind: "pakka.catalog-configuration",
	version: 1,
	checkpointWhen: () => true,
	scope: "session",
	family: true,
	initial: () => ({ namespace: "", receipt: null }),
});
type CatalogDeliveryRecord = {
	namespace: string;
	record: StoredDelivery | null;
	order: number;
	previous: string | null;
	previousTarget: string | null;
};
const CatalogDeliveryDoc = defineDocFamily<CatalogDeliveryRecord, null>({
	kind: "pakka.catalog-delivery",
	version: 1,
	checkpointWhen: () => true,
	scope: "session",
	family: true,
	initial: () => ({ namespace: "", record: null, order: 0, previous: null, previousTarget: null }),
});
const CoordinatorDoc = defineDocFamily<
	JsonRepresentation<{ version: number; options: RuntimeStoreOptions; data: JsonObject }>,
	JsonRepresentation<RuntimeStoreOptions>
>({
	kind: "pakka.coordinator",
	version: 1,
	checkpointWhen: () => true,
	scope: "session",
	family: true,
	initial: (options) => ({ version: 0, options: { ...options }, data: {} }),
});
const RecordLegacyFenceDoc = defineDocFamily<{ frozen: boolean; version: number }, null>({
	kind: "pakka.record-legacy-fence",
	version: 1,
	checkpointWhen: () => true,
	scope: "session",
	family: true,
	initial: () => ({ frozen: false, version: 0 }),
});
const RecordCellDoc = defineDocFamily<{ version: number; data: JsonRepresentation<JsonObject> | null }, null>(
	{
		kind: "pakka.record-cell",
		version: 1,
		checkpointWhen: () => true,
		scope: "session",
		family: true,
		initial: () => ({ version: 0, data: null }),
	},
);
const RecordWorkDoc = defineDoc<{
	items: Record<string, { namespace: string; key: string; state: string; fingerprint: string }>;
}>({
	kind: "pakka.record-work",
	version: 1,
	checkpointWhen: () => true,
	scope: "session",
	initial: () => ({ items: {} }),
});
const RecordSequenceDoc = defineDocFamily<{ sequence: number }, null>({
	kind: "pakka.record-sequence",
	version: 1,
	checkpointWhen: () => true,
	scope: "session",
	family: true,
	initial: () => ({ sequence: 0 }),
});
const RecordReceiptDoc = defineDocFamily<{ receipt: JsonRepresentation<RuntimeRecordsReceipt> | null }, null>(
	{
		kind: "pakka.record-receipt",
		version: 1,
		checkpointWhen: () => true,
		scope: "session",
		family: true,
		initial: () => ({ receipt: null }),
	},
);
const RecordStreamDoc = defineDocFamily<{ count: number }, null>({
	kind: "pakka.record-stream",
	version: 1,
	checkpointWhen: () => true,
	scope: "session",
	family: true,
	initial: () => ({ count: 0 }),
});
const RecordItemDoc = defineDocFamily<{ data: JsonRepresentation<JsonObject> | null }, null>({
	kind: "pakka.record-item",
	version: 1,
	checkpointWhen: () => true,
	scope: "session",
	family: true,
	initial: () => ({ data: null }),
});
const DisplayEntry = defineEntry<JsonRepresentation<DisplayWrite>>("pakka.display");
const DisplayReceipts = defineDocFamily<
	{ count: number; receipts: Record<string, { fingerprint: string; entryId: string }> },
	null
>({
	kind: "pakka.display-receipts",
	version: 1,
	checkpointWhen: () => true,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	family: true,
	initial: () => ({ count: 0, receipts: {} }),
});
type BackendJob = JsonRepresentation<{
	spec: RuntimeJobSpec;
	version: number;
	fingerprint: string;
	taskId: string;
	state: RuntimeJobReceipt["state"];
	checkpoint: JsonObject;
	result?: JsonObject;
	nativeTerminal?: "completed" | "aborted";
}>;
type BackendJobs = { options: JsonRepresentation<RuntimeJobOptions>; jobs: Record<string, BackendJob> };
const BackendJobsDoc = defineDocFamily<BackendJobs, JsonRepresentation<RuntimeJobOptions>>({
	kind: "pakka.backend-jobs",
	version: 1,
	checkpointWhen: () => true,
	scope: "session",
	family: true,
	initial: (options) => ({ options: { ...options }, jobs: {} }),
});
type JobInput = { options: JsonRepresentation<RuntimeJobOptions>; id: string };
type JobCheckpoint =
	| { phase: "pending"; data: JsonRepresentation<JsonObject> }
	| { phase: "running"; data: JsonRepresentation<JsonObject> };
function boundedJobData(value: JsonObject): JsonRepresentation<JsonObject> {
	json(value);
	if (
		!value ||
		typeof value !== "object" ||
		Array.isArray(value) ||
		Buffer.byteLength(JSON.stringify(value)) > 65536
	)
		throw new MutationDenied("Invalid bounded job data");
	return storedJson<JsonRepresentation<JsonObject>>(value);
}
function jobRecord(
	state: Readonly<BackendJobs>,
	options: RuntimeJobOptions,
	id: string,
	taskId?: string,
): BackendJob {
	if (hash(state.options) !== hash(options)) throw new Error("Backend job options conflict");
	const row = state.jobs[id];
	if (!row) throw new MutationDenied("Unknown backend job receipt");
	if (
		!validKey(row.spec?.actorId) ||
		!validKey(row.spec?.requestId) ||
		!validKey(row.spec?.definition) ||
		hash(row.spec) !== row.fingerprint ||
		id !== "job-" + hash([options.namespace, row.spec.actorId, row.spec.requestId]) ||
		!Number.isSafeInteger(row.version) ||
		row.version < 1 ||
		!/^[0-9]+$/.test(row.taskId) ||
		(taskId !== undefined && row.taskId !== taskId) ||
		!["queued", "running", "done", "unknown"].includes(row.state)
	)
		throw new Error("Backend job provenance unknown");
	boundedJobData(row.checkpoint);
	if (row.result !== undefined) boundedJobData(row.result);
	return row;
}
function jobReceipt(row: Readonly<BackendJob>, id: string): RuntimeJobReceipt {
	return copy({
		...row.spec,
		id,
		state: row.state,
		checkpoint: row.checkpoint,
		...(row.result !== undefined ? { result: row.result } : {}),
		...(row.nativeTerminal ? { nativeTerminal: row.nativeTerminal } : {}),
	});
}
function checkJobCapacity(state: BackendJobs): void {
	if (
		Object.keys(state.jobs).length > state.options.maxJobs ||
		Buffer.byteLength(JSON.stringify(state)) > state.options.maxBytes
	)
		throw new MutationDenied("Backend job retention capacity exhausted");
}
/** Native phases and in-progress markers stay in the adapter; an uncertain phase never replays host code. */
function backendJobTask(definition: RuntimeJobDefinition, validate: (ref: ConversationRef) => void) {
	return defineTask<JobInput, JobCheckpoint, null>({
		name: "pakka.backend-job." + definition.id,
		version: definition.version,
		initial: () => ({ phase: "pending", data: {} }),
		phases: {
			pending: async (task, runtime, context) => {
				const { options, id } = task.input;
				let started: BackendJob | undefined,
					transitioned = false;
				const authorize = () => {
					if (context.abortSignal?.aborted) throw context.abortSignal.reason;
					if (transitioned) throw new Error("Job step already checkpointed");
					if (!started) throw new Error("Job not started");
					validate(started.spec.target);
					checkAuthority(() => definition.authorize(started!.spec.actorId, copy(started!.spec.target)));
				};
				const unknown = async () => {
					await runtime.commit(async (tx) => {
						const state = await tx.doc(BackendJobsDoc, options.namespace, options),
							row = jobRecord(state, options, id, String(task.id));
						if (row.state !== "done") {
							row.state = "unknown";
							row.nativeTerminal = "completed";
						}
						return { status: "terminal", outcome: { status: "completed", result: null } };
					}, context);
				};
				try {
					await runtime.commit(async (tx) => {
						const state = await tx.doc(BackendJobsDoc, options.namespace, options),
							row = jobRecord(state, options, id, String(task.id));
						if (
							row.version !== definition.version ||
							row.spec.definition !== definition.id ||
							row.state !== "queued" ||
							hash(row.checkpoint) !== hash(task.state.checkpoint.data)
						)
							throw new Error("Job checkpoint/provenance unknown");
						started = storedJson<BackendJob>(row);
						authorize();
						row.state = "running";
						started = storedJson<BackendJob>(row);
						return {
							status: "running",
							checkpoint: { phase: "running", data: copy(task.state.checkpoint.data) },
						};
					}, context);
					const port: RuntimeJobContext = Object.freeze({
						job: jobReceipt(started!, id),
						checkpoint: copy(task.state.checkpoint.data),
						check: authorize,
						advance: async (data: JsonObject) => {
							authorize();
							const next = boundedJobData(data);
							// Durable progress uses JSON structural equality, not key order or object identity.
							if (isDeepStrictEqual(next, storedJson<JsonObject>(task.state.checkpoint.data)))
								throw new Error("Job checkpoint must make durable progress");
							await runtime.commit(async (tx) => {
								const state = await tx.doc(BackendJobsDoc, options.namespace, options),
									row = jobRecord(state, options, id, String(task.id));
								authorize();
								row.state = "queued";
								row.checkpoint = next;
								checkJobCapacity(state);
								return { status: "running", checkpoint: { phase: "pending", data: next } };
							}, context);
							transitioned = true;
						},
						complete: async (data: JsonObject) => {
							authorize();
							const result = boundedJobData(data);
							await runtime.commit(async (tx) => {
								const state = await tx.doc(BackendJobsDoc, options.namespace, options),
									row = jobRecord(state, options, id, String(task.id));
								authorize();
								row.state = "done";
								row.result = result;
								row.nativeTerminal = "completed";
								checkJobCapacity(state);
								return { status: "terminal", outcome: { status: "completed", result: null } };
							}, context);
							transitioned = true;
						},
						sleep: async (ms: number) => {
							if (!Number.isSafeInteger(ms) || ms < 1 || ms > 3600000)
								throw new Error("Invalid finite job sleep");
							// Public invocation timer preserves the existing awaited sleep contract.
							// The durable in-progress marker still makes a lost invocation unknown.
							await new Promise<void>((resolve, reject) => {
								const signal = runtime.signal;
								const abort = () => {
									disarm();
									reject(signal.reason);
								};
								const disarm = runtime.setTimer(() => {
									signal.removeEventListener("abort", abort);
									resolve();
								}, ms);
								signal.addEventListener("abort", abort, { once: true });
								if (signal.aborted) abort();
							});
						},
					});
					await definition.run(port);
					if (!transitioned) await unknown();
				} catch (error) {
					if (context.abortSignal?.aborted) throw error;
					if (!transitioned) await unknown();
				}
			},
			running: async (task, runtime, context) => {
				// Recovery of an in-progress handler is uncertain even when the JSON checkpoint is valid.
				await runtime.commit(async (tx) => {
					const state = await tx.doc(BackendJobsDoc, task.input.options.namespace, task.input.options),
						row = jobRecord(state, task.input.options, task.input.id, String(task.id));
					if (row.state !== "done") {
						row.state = "unknown";
						row.nativeTerminal = "completed";
					}
					return { status: "terminal", outcome: { status: "completed", result: null } };
				}, context);
			},
		},
		abort: async (task, runtime, context) => {
			await runtime.commit(async (tx) => {
				const state = await tx.doc(BackendJobsDoc, task.input.options.namespace, task.input.options),
					row = jobRecord(state, task.input.options, task.input.id, String(task.id));
				if (row.state !== "done") {
					row.state = "unknown";
					row.nativeTerminal = "aborted";
				}
				return { status: "terminal", outcome: { status: "aborted" } };
			}, context);
		},
	});
}
const BackgroundAnchor = defineTask<{}, { phase: "hold"; tick: number }, null>({
	name: "pakka.background-anchor",
	version: 1,
	initial: () => ({ phase: "hold", tick: 0 }),
	phases: {
		hold: async (task, runtime, context) => {
			await runtime.sleepUntil(
				runtime.now() + 3600000,
				{ phase: "hold", tick: task.state.checkpoint.tick + 1 },
				context,
			);
		},
	},
	abort: async (_task, runtime, context) => {
		await runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context);
	},
});
function checkAuthority(check: () => void): void {
	try {
		check();
	} catch (error) {
		throw new MutationDenied(error instanceof Error ? error.message : String(error));
	}
}
function storedJson<T>(value: unknown): T {
	try {
		json(value);
		return JSON.parse(JSON.stringify(value)) as T;
	} catch (error) {
		throw new MutationDenied("Invalid finite JSON: " + String(error));
	}
}
function validKey(value: string): boolean {
	return typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value);
}
function conversationId(value: string): ConversationId {
	if (!/^(0|[1-9][0-9]*)$/.test(value) || !Number.isSafeInteger(Number(value)))
		throw new Error("Invalid Conversation identity");
	return Number(value) as ConversationId;
}

type PendingAttempt = Mutable<PrimaryAttempt>;
const PrimaryWorkDoc = defineDocFamily<{ value: JsonRepresentation<WorkRecord> | null }, null>({
	kind: "pakka.primary-work",
	version: 1,
	checkpointWhen: () => true,
	scope: "session",
	family: true,
	initial: () => ({ value: null }),
});
const PrimaryIndexDoc = defineDocFamily<{ workId: string; first: string }, null>({
	kind: "pakka.primary-index",
	version: 1,
	checkpointWhen: () => true,
	scope: "session",
	family: true,
	initial: () => ({ workId: "", first: "" }),
});
const RetryPolicyDoc = defineDocFamily<
	{ policy: JsonRepresentation<RetryPolicy> | null; revision: string; personal: boolean },
	null
>({
	kind: "pakka.retry-policy",
	version: 1,
	checkpointWhen: () => true,
	scope: "session",
	family: true,
	initial: () => ({ policy: null, revision: "default", personal: false }),
});
const RetryDecisionDoc = defineDocFamily<{ fingerprint: string; accepted: boolean }, null>({
	kind: "pakka.retry-decision",
	version: 1,
	checkpointWhen: () => true,
	scope: "session",
	family: true,
	initial: () => ({ fingerprint: "", accepted: false }),
});
const retrySettingsKey = (person: string, target: ConversationRef | null) =>
	hash(
		target
			? ["conversation", target.sessionId, target.key, target.conversationId, target.incarnation]
			: ["person", person],
	);
const retryRouteKey = (
	source: { route: string; generation?: unknown; policy: unknown },
	ref: ConversationRef,
) => hash([source.route, source.generation ?? null, source.policy, ref.profile]);
const retryIndexKey = (id: ConversationId, kind: "task" | "entry", key: string) =>
	hash([String(id), "retry", kind, key]);
async function storedStep(tx: Tx, id: ConversationId, step: RetryStep) {
	const page = await tx.scanEntries(
		{ conversationId: id, minEntryId: Number(step.anchor) as EntryId, order: "ascending" },
		2,
	);
	const [anchor, e] = page.items;
	if (
		!anchor ||
		String(anchor.id) !== step.anchor ||
		!e ||
		e.kind !== AssistantEntry.kind ||
		String(e.byTaskId) !== step.taskId ||
		e.conversationId !== id ||
		e.model?.length !== 1 ||
		e.model[0]?.role !== "assistant"
	)
		return null;
	return { entryId: String(e.id), message: e.model[0] };
}

function primaryKey(id: ConversationId, kind: "latest" | "receipt" | "continuation", value = "") {
	return hash([String(id), kind, value]);
}
function inputReceipt(requestId: string | undefined) {
	// The Host receipt survives withdrawal. Each explicitly authorized
	// placement of that receipt needs a fresh native idempotency key.
	const match = /^pakka\.(?:catalog|direct\.[0-9a-f-]+)\.(.+)$/.exec(requestId ?? "");
	return match?.[1] ?? null;
}
async function registerPrimary(
	tx: Tx,
	id: ConversationId,
	sub: SubmissionId,
	receiptId: string,
	first: EntryId,
	recipient?: { principal: string; target: ConversationRef },
) {
	const workId = randomUUID();
	if (recipient)
		(await tx.doc(PrimaryIndexDoc, retryIndexKey(id, "entry", String(first)), null)).workId = workId;
	const head = await tx.doc(PrimaryIndexDoc, primaryKey(id, "latest"), null);
	head.workId = workId;
	head.first ||= String(first);
	(await tx.doc(PrimaryIndexDoc, primaryKey(id, "receipt", receiptId), null)).workId = workId;
	const doc = await tx.doc(PrimaryWorkDoc, workId, null);
	doc.value = {
		workId,
		...(recipient ? { retry: { ...recipient, chains: [] } } : {}),
		first: String(first),
		leaf: String(first),
		runInputs: [String(sub)],
		inputs: [{ submissionId: String(sub), entryId: String(first), receiptId }],
		toolGroups: [],
		attempts: [],
		continuations: [],
		managed: false,
		route: "",
	};
}
function attachContext(
	source: readonly MessageDTO[],
	mounted: { prefix: Record<string, string>; tail: Record<string, string> } | undefined,
	at: number,
) {
	const messages = clean<Message[]>(source);
	if (mounted && Object.keys(mounted.prefix).length) {
		const first = messages[0];
		const sections = Object.fromEntries(
			Object.entries(mounted.prefix).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
		);
		if (first?.role === "system")
			messages[0] = { ...first, sections: { ...sections, ...first.sections }, timestamp: 0 };
		else messages.unshift({ role: "system", content: "", sections, timestamp: 0 });
	}
	if (mounted && Object.keys(mounted.tail).length)
		messages.push({ role: "system", content: "", sections: mounted.tail, timestamp: at });
	return messages;
}

// Native API encoding only. No registry, auth resolver, ambient key or network
// transport is used. Both the payload callback and the fetch boundary stop here.
async function encodePrimary(
	model: Model<Api>,
	messages: Message[],
	sessionId: string | undefined,
	thinking: ModelThinkingLevel | undefined,
) {
	let result: unknown;
	const { normalizeContext } = await import("@earendil-works/pi-ai");
	const transcript = normalizeContext({ messages });
	const options = {
		maxRetries: 0,
		apiKey: "preview",
		sessionId,
		reasoning: thinking === "off" ? undefined : thinking,
		fetch: async () => {
			throw Error("Preview transport refused");
		},
		onPayload: (payload: unknown) => {
			result = payload;
			throw Error("Preview complete");
		},
	};
	if (model.api === "openai-completions") {
		const api = await loadOpenAiCompletions();
		await api.streamSimple(model as Model<"openai-completions">, transcript, options).result();
	} else if (model.api === "openai-responses") {
		const api = await import("@earendil-works/pi-ai/api/openai-responses");
		await api.streamSimple(model as Model<"openai-responses">, transcript, options).result();
	}
	return result;
}

// Same native task, model and exactly one immutable terminal after the request.
// An edit, a second terminal or a later branch cannot stand in for this stop.
async function primaryErrorTail(
	tx: Tx,
	id: ConversationId,
	work: WorkRecord,
	last: PrimaryAttempt,
	leaf: EntryId,
) {
	if (!work.leaf || !last.reserved || (last.status !== "local-refusal" && last.status !== "provider-refusal"))
		return false;
	const page = await tx.scanEntries(
		{ conversationId: id, minEntryId: Number(work.leaf) as EntryId, order: "ascending" },
		3,
	);
	const [anchor, terminal] = page.items;
	const response = terminal?.model?.[0];
	if (
		page.items.length !== 2 ||
		String(anchor?.id) !== work.leaf ||
		terminal?.id !== leaf ||
		terminal.conversationId !== id ||
		terminal.kind !== AssistantEntry.kind ||
		String(terminal.byTaskId) !== last.taskId ||
		terminal.model?.length !== 1 ||
		response?.role !== "assistant" ||
		!emptyPrimaryError(last, response)
	)
		return false;
	if (last.status === "provider-refusal") return true;
	// Legacy local-refusal alone does not prove that the provider wasn't entered.
	return (
		last.reason === "unavailable" &&
		work.setupFailure?.attemptId === last.attemptId &&
		work.setupFailure.timestamp === response.timestamp
	);
}

type PrimaryStreamCall = Models["streamSimple"];
type PrimaryProgress = "empty" | "partial" | "output";
function hasPrimaryOutput(message: AssistantMessage) {
	return message.content.some((p) => p.type !== "thinking" && (p.type !== "text" || p.text.length > 0));
}
interface PrimaryDispatch {
	actual?: Model<Api>;
	payload: (body: unknown, model: Model<Api>) => Promise<unknown>;
	settle: (
		message: AssistantMessage,
		statuses: readonly number[],
		progress: PrimaryProgress,
		setup: boolean,
		retryAfter?: string,
	) => Promise<boolean>;
	check: () => void;
	verify: (body: unknown) => void;
}
const primaryDispatches = new WeakMap<AbortSignal, PrimaryDispatch>();

// Durable owns one generation. Keep the same context, provider options and
// authority callback for its single, narrowly authorized output adjustment.
function primaryModelsGuard(base: Models): Models {
	return new Proxy(base, {
		get(target, key) {
			if (key !== "streamSimple") {
				const value = Reflect.get(target, key, target);
				return typeof value === "function" ? value.bind(target) : value;
			}
			const stream: PrimaryStreamCall = (model, context, options) => {
				const gate = options?.signal && primaryDispatches.get(options.signal);
				if (!gate) return target.streamSimple(model, context, { ...options, maxRetries: 0 });
				const output = createAssistantMessageEventStream();
				const run = async () => {
					for (let step = 0; step < 2; step++) {
						const statuses: number[] = [];
						let retryAfter: string | undefined;
						let progress: PrimaryProgress = "empty";
						// Pi Models runs transformHeaders after resolving auth and before entering
						// the provider. Track that boundary separately on the adjusted attempt.
						let setup = true;
						const inner = target.streamSimple(model, context, {
							...options,
							maxRetries: 0,
							transformHeaders: (headers) => {
								setup = false;
								return options?.transformHeaders ? options.transformHeaders(headers) : headers;
							},
							onPayload: async (body, actual) => {
								gate.actual = actual;
								const prepared = await options?.onPayload?.(body, actual);
								gate.check();
								// Only the body checked and persisted by the matching generation hook may leave.
								gate.verify(prepared);
								return prepared;
							},
							onResponse: async (response, actual) => {
								statuses.push(response.status);
								retryAfter = response.headers?.["retry-after"];
								await options?.onResponse?.(response, actual);
							},
						});
						for await (const event of inner) {
							if (event.type !== "error") setup = false;
							if (event.type === "error" || event.type === "done") continue;
							// A provider may omit previously streamed fragments from its final error.
							if (progress !== "output") {
								if (
									event.type.startsWith("toolcall_") ||
									(event.type === "text_delta" && event.delta) ||
									hasPrimaryOutput(event.partial)
								)
									progress = "output";
								else if (event.partial.content.length) progress = "partial";
							}
							output.push(event);
						}
						const message = await inner.result();
						if ((await gate.settle(message, statuses, progress, setup, retryAfter)) && step === 0) continue;
						if (message.stopReason === "error" || message.stopReason === "aborted")
							output.push({ type: "error", reason: message.stopReason, error: message });
						else
							output.push({
								type: "done",
								reason: message.stopReason as "stop" | "length" | "toolUse",
								message,
							});
						output.end(message);
						return;
					}
				};
				void run().catch(() =>
					output.end({
						role: "assistant",
						content: [],
						provider: model.provider,
						api: model.api,
						model: model.id,
						usage: {
							input: 0,
							output: 0,
							cacheRead: 0,
							cacheWrite: 0,
							totalTokens: 0,
							cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
						},
						timestamp: Date.now(),
						stopReason: "error",
						errorMessage: "Primary settlement unavailable",
					}),
				);
				return output;
			};
			return stream;
		},
	});
}

const allowPrimary = () => {};
export class DurableAdapter {
	#primaryRoute(attempt?: PendingAttempt) {
		const options = this.#options;
		const ref = modelReference(options);
		const registry = primaryModels(options, this.#rawModels);
		const owner = ref && registry.getProvider(ref.provider);
		const selected = ref && registry.getModel(ref.provider, ref.modelId);
		if (!ref || !owner || !selected) throw new RequestPreparationBlockedError("Model unavailable");
		const model = structuredClone(selected);
		const revision = options.configuredInferenceRevision;
		const generation = revision?.(ref.provider);
		const address = copy({
			provider: model.provider,
			model: model.id,
			api: model.api,
			baseUrl: model.baseUrl,
		});
		if (attempt) {
			attempt.provider = model.provider;
			attempt.model = model.id;
			attempt.api = model.api;
		}
		const route = hash(address);
		const policy = capacity(options.primaryCapacity?.(address));
		const check = (actual?: Model<Api>) => {
			if (
				this.#disposed ||
				this.#failedReason ||
				this.#options !== options ||
				this.#modelCatalogReadiness() !== "ready" ||
				primaryModels(options, this.#rawModels) !== registry ||
				registry.getProvider(ref.provider) !== owner ||
				!isDeepStrictEqual(registry.getModel(ref.provider, ref.modelId), model) ||
				(revision && (!generation || generation !== revision(ref.provider))) ||
				!isDeepStrictEqual(policy, capacity(options.primaryCapacity?.(address))) ||
				(actual &&
					(actual.provider !== model.provider ||
						actual.id !== model.id ||
						actual.api !== model.api ||
						actual.baseUrl !== model.baseUrl))
			)
				throw new RequestPreparationBlockedError("Primary source changed");
		};
		return { model, policy, route, check, generation };
	}
	async #openPrimary(taskId: TaskId) {
		const id = this.#conversation.id;
		const requestId = randomUUID();
		const opened = await this.#persist(async (tx) => {
			const live = await tx.doc(LiveDoc, id);
			const run = live.run;
			if (!run || run.taskId !== taskId || !run.inputs.length)
				throw new MutationDenied("Stale generation task");
			const head = await tx.doc(PrimaryIndexDoc, primaryKey(id, "latest"), null);
			const submissions = [];
			for (const native of run.inputs) {
				const sub = await tx.submission(native);
				if (!sub || sub.conversationId !== id || sub.status !== "placed")
					throw new MutationDenied("Invalid run input");
				submissions.push(sub);
			}
			const first = String(run.first ?? submissions[0]!.entry ?? "");
			let work = head.workId ? (await tx.doc(PrimaryWorkDoc, head.workId, null)).value : null;
			if (!work || work.first !== first) {
				if (submissions[0]!.type !== "input" || !submissions[0]!.entry)
					throw new MutationDenied("Missing work provenance");
				const receiptId = inputReceipt(submissions[0]!.requestId);
				await registerPrimary(
					tx,
					id,
					submissions[0]!.id,
					receiptId ?? "legacy-" + submissions[0]!.id,
					submissions[0]!.entry,
				);
				work = (await tx.doc(PrimaryWorkDoc, head.workId, null)).value!;
			}
			for (const sub of submissions) {
				if (
					sub.type !== "input" ||
					!sub.entry ||
					work.inputs.some((input) => input.submissionId === String(sub.id))
				)
					continue;
				const receiptId = inputReceipt(sub.requestId);
				work.inputs.push({ submissionId: String(sub.id), entryId: String(sub.entry), receiptId });
				if (receiptId)
					(await tx.doc(PrimaryIndexDoc, primaryKey(id, "receipt", receiptId), null)).workId = work.workId;
			}
			work.runInputs = run.inputs.map(String);
			const continuation = work.continuations.at(-1);
			const selected = modelReference(this.#options);
			const attempt: PendingAttempt = {
				attemptId: randomUUID(),
				requestId,
				taskId: String(taskId),
				model: selected?.modelId ?? "",
				provider: selected?.provider ?? "",
				api: "",
				reserved: false,
				status: "preparing",
				reason: null,
				fingerprint: null,
				inputTokens: null,
				lowerBound: null,
				hardInputTokens: null,
				outputTokens: null,
				providerInputTokens: null,
				providerLimit: null,
				artifactVersion: null,
				adoptionId: null,
				continuationId: continuation?.continuationId ?? null,
				retryOf: null,
			};
			const previous = work.attempts.at(-1);
			const prior = storedJson<WorkRecord>(work);
			const retryUnsafe = prior.attempts.some((a) => unresolvedForDispatch(prior, a));
			work.attempts.push(attempt);
			return {
				attempt,
				workId: work.workId,
				first: head.first,
				inputs: storedJson<WorkRecord["inputs"]>(work.inputs),
				retryUnsafe,
				continuation: continuation
					? storedJson<WorkRecord["continuations"][number]>(continuation)
					: undefined,
				firstContinuation: !!continuation && previous?.continuationId !== continuation.continuationId,
			};
		});
		return opened;
	}
	async #recordPrimary(
		workId: string,
		attempt: PendingAttempt,
		update?: (work: JsonRepresentation<WorkRecord>) => void,
		reserve = false,
	) {
		return this.#persist(async (tx) => {
			const work = (await tx.doc(PrimaryWorkDoc, workId, null)).value;
			if (!work || work.attempts.at(-1)?.attemptId !== attempt.attemptId)
				throw new MutationDenied("Primary attempt changed");
			let available = true;
			if (reserve && this.#managed) {
				const state = await tx.doc(RuntimeDoc);
				available = !exceedsSessionLimit(state.budget.primaryAttempts, state.limits.maxPrimaryAttempts);
				if (available) state.budget.primaryAttempts++;
			}
			if (reserve) attempt.reserved = available;
			update?.(work);
			work.attempts[work.attempts.length - 1] = storedJson(attempt);
			return available;
		});
	}
	#continuationGuards = new Map<string, () => void>();

	#primaryGate?: {
		taskId: TaskId;
		gate: PrimaryDispatch;
	};
	async #preparePrimary(
		taskId: TaskId,
		profile: string,
		signal: AbortSignal | undefined,
		facets: readonly (() => void)[],
	) {
		const opened = await this.#openPrimary(taskId);
		const { workId } = opened;
		let { attempt } = opened;
		let denied = false;
		let reason: PrimaryAttempt["reason"] = "unavailable";
		const refuse = async (detail: string) => {
			denied = true;
			attempt.status = "local-refusal";
			attempt.reason = reason;
			await this.#recordPrimary(workId, attempt);
			return { block: detail };
		};
		this.#primaryGate = undefined;
		try {
			if (opened.retryUnsafe) return await refuse("Unresolved earlier attempt");
			const readiness = await this.#prepareModels();
			await this.refreshCache(true);
			if (this.#cacheStale || this.#failedReason) return await refuse("Conversation state cache unavailable");
			const frame = this.frame();
			const history = primaryHistory(frame.projection, opened.inputs);
			const managed =
				history.complete &&
				frame.projection.find((e) => e.messages.some((m) => m.role === "user"))?.sourceEntryId ===
					opened.first &&
				this.#allEntries.every((e) => e.conversationId === this.#conversation.id) &&
				opened.inputs.every((i) => i.receiptId !== null && !i.receiptId.startsWith("legacy-"));
			// A tool may have completed before catalog preparation, route validation
			// or execution setup failed. Keep its references at the actual stop point.
			await this.#recordPrimary(workId, attempt, (w) => {
				w.leaf = frame.leafId;
				w.toolGroups = storedJson(history.groups);
				w.managed = managed;
			});
			if (readiness !== "ready") return await refuse("Model catalog unavailable");
			const route = this.#primaryRoute(attempt);
			const { model, policy } = route;
			const continuation = opened.continuation;
			const authority = continuation
				? this.#continuationGuards.get(continuation.continuationId)
				: allowPrimary;
			const current = () => {
				if (!authority || signal?.aborted)
					throw new RequestPreparationBlockedError("Primary operation no longer authorized");
				checkAuthority(authority);
				route.check();
			};
			attempt.hardInputTokens = policy.hardInputTokens ?? null;
			reason = "authority";
			current();
			try {
				await this.#execution();
			} catch {
				return await refuse("Execution environment unavailable");
			}
			const cutTarget = continuation?.cut && opened.firstContinuation ? continuation.target : null;
			if (cutTarget !== null && continuation?.cutRoute !== route.route)
				return await refuse("Authorized cut route changed");
			const scope: RequestScope = {
				workId,
				managed,
				cutTarget,
				requestId: attempt.requestId,
				api: model.api,
				protectedEntryIds: history.protectedEntryIds,
			};
			reason = "source";
			current();
			const mounted = await this.#mountContext(profile, signal);
			const at = Date.now();
			const compose = (messages: readonly MessageDTO[]) => attachContext(messages, mounted, at);
			const checkSources = () => {
				try {
					current();
					for (const check of facets) check();
					mounted?.check();
				} catch {
					reason = "authority";
					throw new RequestPreparationBlockedError("Primary context authority changed");
				}
			};
			const preview = async (messages: readonly MessageDTO[]) => {
				checkSources();
				const encoded = await encodePrimary(
					model,
					compose(messages),
					frame.providerSessionId,
					this.#options.thinkingLevel,
				);
				const result = await measure(scope, policy, encoded, messages);
				checkSources();
				return result;
			};
			reason = "projection";
			const permitted = await this.#control.project(signal, mounted?.slots, {
				requestId: attempt.requestId,
				measure: preview,
			});
			if ("block" in permitted) {
				attempt.artifactVersion = permitted.artifactVersion ?? null;
				return await refuse(permitted.block);
			}
			const guard = () => {
				if (denied) throw new RequestPreparationBlockedError("Primary request refused");
				permitted.check();
				checkSources();
			};
			attempt.artifactVersion = permitted.artifactVersion ?? null;
			const remember = (p: ProjectionPreview) => {
				attempt.fingerprint = p.fingerprint;
				attempt.inputTokens = p.inputTokens;
				attempt.outputTokens = p.outputTokens;
				attempt.lowerBound = p.lowerBound;
			};
			const needsProof =
				!!permitted.fingerprint || policy.hardInputTokens !== undefined || cutTarget !== null;
			let expected = permitted.fingerprint;
			if (needsProof) {
				const p = await preview(permitted.messages);
				remember(p);
				const problem = limitReason(p);
				if (problem) {
					reason = problem;
					if (permitted.projectionReason) attempt.projectionReason = permitted.projectionReason;
					return await refuse("Primary input " + problem);
				}
				if ((expected && p.fingerprint !== expected) || (cutTarget !== null && !permitted.adopt))
					return await refuse("Unverified projection");
				expected = p.fingerprint;
			}
			reason = "authority";
			guard();
			if (
				!(await this.#recordPrimary(
					workId,
					attempt,
					(w) => {
						w.route = route.route;
					},
					true,
				))
			) {
				reason = "budget";
				return await refuse("Session primary attempt budget exhausted");
			}
			guard();
			const messages = compose(permitted.messages);
			if (!signal) return await refuse("Primary signal unavailable");
			let dispatched = false;
			let collected: unknown;
			let wireDigest: string | undefined;
			let actualDigest: string | undefined;
			let adjustment: { value: number; field: string } | undefined;
			const queueClear = async (tx: Tx) => {
				const record = (await tx.doc(PrimaryWorkDoc, workId, null)).value;
				if (
					!record ||
					record.attempts.at(-1)?.attemptId !== attempt.attemptId ||
					record.attempts.slice(0, -1).some((a) => unresolvedForDispatch(storedJson<WorkRecord>(record), a))
				)
					throw new MutationDenied("No retry authority");
				const live = await tx.doc(LiveDoc, this.#conversation.id);
				const pending = (await tx.doc(InboxDoc, this.#conversation.id)).items;
				if (
					pending.length ||
					live.run?.taskId !== taskId ||
					!isDeepStrictEqual(live.run.inputs.map(String), record.runInputs.slice()) ||
					String(await tx.latestEntryId(this.#conversation.id)) !== record.leaf
				)
					return false;
				checkAuthority(guard);
				return true;
			};
			const gate: PrimaryDispatch = {
				check: guard,
				verify: (body) => {
					if (
						!dispatched ||
						!actualDigest ||
						!body ||
						actualDigest !== hash(JSON.parse(JSON.stringify(body)))
					)
						throw Error("Missing or changed verified payload");
				},
				payload: async (original, actual) => {
					try {
						if (dispatched || denied || !gate.actual)
							throw new Error("Duplicate or unbound provider request");
						reason = "source";
						guard();
						route.check(actual);
						route.check(gate.actual);
						const digest = hash(JSON.parse(JSON.stringify(original)));
						if (adjustment && (digest !== wireDigest || !(await this.#persist(queueClear))))
							throw Error("Retry context changed");
						wireDigest = digest;
						const body = adjustment
							? { ...(original as Record<string, unknown>), [adjustment.field]: adjustment.value }
							: original;
						const p = await measure(scope, policy, body, permitted.messages);
						remember(p);
						reason = limitReason(p) ?? "protocol";
						if ((!adjustment && expected && p.fingerprint !== expected) || limitReason(p))
							throw Error("Provider payload mismatch");
						guard();
						if (permitted.adopt && !adjustment) {
							reason = "projection";
							attempt.artifactVersion = await permitted.adopt(guard, {
								workId,
								attemptId: attempt.attemptId,
								fingerprint: p.fingerprint,
							});
							attempt.adoptionId = permitted.adoptionId!;
						}
						reason = "authority";
						guard();
						attempt.status = "possible-send";
						await this.#recordPrimary(workId, attempt);
						if ((adjustment || continuation) && !(await this.#persist(queueClear)))
							throw Error("Dispatch boundary moved");
						// The public provider has passed its single-payload checks. Count a
						// replacement only after this transaction, never on the timer or claim.
						await this.#persist(async (tx) => {
							const r = (await tx.doc(PrimaryWorkDoc, workId, null)).value;
							if (!r?.retry || !r.leaf) return;
							if (r.attempts.at(-1)?.attemptId !== attempt.attemptId)
								throw new MutationDenied("Stale generation");
							const retry = r.retry;
							const id = this.#conversation.id;
							const key = retrySettingsKey("", retry.target);
							const config = (await tx.doc(RetryPolicyDoc, key, null)).policy;
							const pending = retry.chains.at(-1)?.pending;
							const replacement =
								!!pending && pending.id === attempt.continuationId && opened.firstContinuation;
							if (!replacement && !adjustment) {
								retry.chains.push({
									generationId: attempt.attemptId,
									policy: storedJson(config ?? retryDefault),
									route: retryRouteKey(route, retry.target),
									steps: [],
									due: null,
									stopped: false,
								});
							}
							const chain = retry.chains.at(-1)!;
							if (adjustment) {
								const prev = chain.steps.at(-1);
								if (!prev) throw new MutationDenied("Missing previous generation");
								prev.attemptId = attempt.attemptId;
								prev.state = "started";
								prev.reason = "unknown";
								prev.manual = false;
								prev.automatic = false;
								chain.due = null;
							} else {
								chain.steps.push({
									attemptId: attempt.attemptId,
									taskId: String(taskId),
									anchor: r.leaf,
									trigger: replacement ? pending!.trigger : "initial",
									state: "started",
									reason: "unknown",
									automatic: false,
									manual: false,
									notBefore: null,
								});
								delete chain.pending;
							}
							(await tx.doc(PrimaryIndexDoc, retryIndexKey(id, "task", String(taskId)), null)).workId =
								workId;
							checkAuthority(guard);
						});
						guard();
						collected = body;
						actualDigest = hash(JSON.parse(JSON.stringify(body)));
						dispatched = true;
						return body;
					} catch {
						await refuse("Provider request refused");
						return undefined;
					}
				},
				settle: async (message, statuses, progress, setup, retryAfter) => {
					if (denied) return false;
					const partial = progress !== "empty";
					const setupFailure =
						!dispatched &&
						setup &&
						!gate.actual &&
						!partial &&
						!statuses.length &&
						!signal.aborted &&
						!message.responseId &&
						!message.deferred &&
						emptyPrimaryError(attempt, message);
					const matched =
						dispatched &&
						message.api === model.api &&
						message.provider === model.provider &&
						message.model === model.id;
					const refusal =
						matched && !partial && actualDigest === hash(JSON.parse(JSON.stringify(collected)))
							? rejection(attempt, collected, message, statuses)
							: undefined;
					if (refusal) {
						attempt.status = "provider-refusal";
						attempt.reason = refusal.reason;
						attempt.providerInputTokens = refusal.input;
						attempt.providerLimit = refusal.limit;
					} else if (matched && ["stop", "toolUse", "length"].includes(message.stopReason)) {
						attempt.status = "response";
						attempt.reason = null;
					} else {
						attempt.status = setupFailure ? "local-refusal" : "unknown";
						attempt.reason = setupFailure
							? "unavailable"
							: statuses.some((n) => n === 400 || n === 422)
								? "inconsistent"
								: "transport";
					}
					const ended = attempt.status === "response";
					const failed = message.stopReason === "error" || message.stopReason === "aborted";
					let outcome: "ineligible" | "error" | "stopped" = "ineligible";
					if (matched && failed && !message.deferred && progress !== "output" && !hasPrimaryOutput(message)) {
						outcome = signal.aborted || message.stopReason === "aborted" ? "stopped" : "error";
					}
					const classification = classifyRetry(statuses, retryAfter, outcome, message.errorMessage ?? "");
					let nextDue: number | null = null;
					await this.#recordPrimary(workId, attempt, (w) => {
						const chain = w.retry?.chains.at(-1);
						const step = chain?.steps.at(-1);
						if (chain && step && step.attemptId === attempt.attemptId) {
							Object.assign(step, classification);
							step.state = ended ? "done" : classification.reason === "unknown" ? "unknown" : "failed";
							if (!ended) settleChain(chain, step);
							nextDue = chain.due;
						}
						if (setupFailure) w.setupFailure = { attemptId: attempt.attemptId, timestamp: message.timestamp };
						if (attempt.status === "response") delete w.holds;
						if (refusal) {
							w.holds ??= {};
							w.holds[route.route] =
								refusal.reason === "input-limit" && attempt.inputTokens
									? Math.max(1, Math.floor(attempt.inputTokens * (refusal.limit / refusal.input) * 0.9))
									: null;
						}
					});
					if (nextDue !== null)
						this.#managed?.retryWake?.(this.#conversation.id, Math.max(50, Number(nextDue) - Date.now()));
					if (!refusal?.fit || adjustment || signal.aborted) return false;
					try {
						if (!(await this.#persist(queueClear))) return false;
						guard();
					} catch {
						return false;
					}
					const next: PendingAttempt = {
						...attempt,
						status: "preparing",
						attemptId: randomUUID(),
						reserved: false,
						retryOf: attempt.attemptId,
						providerInputTokens: null,
						providerLimit: null,
						reason: null,
						outputTokens: refusal.fit.value,
						fingerprint: null,
						adoptionId: null,
					};
					const approved = await this.#persist(async (tx) => {
						if (!(await queueClear(tx))) return false;
						const work = (await tx.doc(PrimaryWorkDoc, workId, null)).value!;
						if (this.#managed) {
							const state = await tx.doc(RuntimeDoc);
							if (exceedsSessionLimit(state.budget.primaryAttempts, state.limits.maxPrimaryAttempts))
								return false;
							state.budget.primaryAttempts++;
						}
						next.reserved = true;
						work.attempts.push(next);
						checkAuthority(guard);
						return true;
					});
					if (!approved) return false;
					attempt = next;
					adjustment = refusal.fit;
					dispatched = false;
					collected = undefined;
					gate.actual = undefined;
					try {
						guard();
					} catch {
						await refuse("Retry authorization changed");
						return false;
					}
					return true;
				},
			};
			primaryDispatches.set(signal, gate);
			this.#primaryGate = { taskId, gate };
			return { messages, check: guard };
		} catch (error) {
			if (
				!(error instanceof LifecycleTransitionRevoked) &&
				!(error instanceof AgentFacetRevoked) &&
				!(error instanceof RequestPreparationBlockedError) &&
				!(error instanceof MutationDenied) &&
				reason === "projection"
			)
				this.markFailed(error instanceof Error ? error : new Error("Projection failure"));
			return await refuse("Primary request " + reason + " refused");
		}
	}

	#executionPending = new Map<string, Promise<{ driver: ExecutionDriver; native: ExecutionEnv }>>();
	#executionOwners = new Set<() => Promise<void>>();
	#executionCleanup: Promise<void> | undefined;
	#harness: Harness;
	#conversation: Conversation;
	#sessionId: string;
	#sessionFile: string;
	#notify: (notice: Notice) => void;
	#control: AdapterControl;
	#options: HostOptions;
	#localModelState: { prepared: boolean; loadFailed: boolean };
	#rawModels: Models;
	#liveObservation: CommitObservation | undefined;
	#lazyObservation = false;
	#executionCacheLoaded = false;
	#statusUnsubscribe: (() => void) | undefined;
	#statusEpoch = 0;
	#previewEntries = new Map<string, { value: IndexedConversationEntry; bytes: number }>();
	#previewEntriesBytes = 0;
	#previewPages = new Map<string, { value: ConversationSnapshot; bytes: number }>();
	#previewPagesBytes = 0;
	#previewVersion = 0;
	#savedPreview?: SavedPreview;
	#assistantText = new AssistantTextFeed();
	#liveVersion = 0;
	#feed = new ObservationFeed();
	#closingObservations = false;
	#run: Promise<void> | undefined;
	#primary: string | undefined;
	#runScope: RunScopeToken | undefined;
	#submissions = new Map<SubmissionId, { id: string; kind: "prompt" | "steer" | "followUp" }>();
	#submissionByPakkaId = new Map<string, SubmissionId>();
	#consumedSubmissions = new Set<string>();
	#blockedSubmissions = new Set<string>();
	#committedSubmissions = new Set<string>();
	#queued = new Map<
		string,
		{ text: string; kind: "prompt" | "steer" | "followUp"; sub?: Submission; cancelled: boolean }
	>();
	#activeRuns = 0;
	#pendingQueue = new Set<Promise<void>>();
	#activeEntries: EntryRecord[] = [];
	#allEntries: EntryRecord[] = [];
	#historyConversationId: string | undefined;
	#cacheRefresh: Promise<void> = Promise.resolve();
	#cacheStale = false;
	#unconfirmedExecutionEffects = false;
	#taskExecutionEffects = new Map<string, { mutated: boolean; unconfirmed: boolean }>();
	#contributions: (readonly Message[])[] = [];
	#contextMessages: readonly Message[] = [];
	#contextSlots = new ContextSlots();
	#selectedSkills: readonly string[] | null | undefined;
	#forkPromise: Promise<void> | undefined;
	#failedReason: string | undefined;
	#failListeners: (() => void)[] = [];
	#disposed = false;
	#providerSessionId: string | undefined;
	#registry: Registry | undefined;
	#facetSubscriptions: (() => void)[] = [];
	#codemodeSandbox: CodemodeSandbox | undefined;
	#nativeInvocations = new WeakMap<
		object,
		{ api: ToolExecutionApi; active: boolean; signal?: AbortSignal }
	>();
	#routes = new Map<ConversationId, DurableAdapter>();
	#managed: ManagedState | undefined;
	#boundedRecords = false;
	#releaseWriter: (() => Promise<void>) | undefined;
	#database: OwnedSqlite | undefined;
	#storage: SqliteStorage | undefined;
	#journalCache = new Map<
		string,
		{ snapshot: ArtifactSnapshot; checksum: string; transactions: Map<number, string> }
	>();
	#workCache = new Map<string, StoredSourceWork>();
	#journalRefresh: Promise<void> = Promise.resolve();
	#inferenceModels = new Map<
		string,
		{ model: Model<Api>; apiKey: string; headers?: Record<string, string> }
	>();

	private constructor(
		harness: Harness,
		conversation: Conversation,
		sessionId: string,
		sessionFile: string,
		notify: (notice: Notice) => void,
		control: AdapterControl,
		options: HostOptions,
		rawModels: Models,
	) {
		this.#harness = harness;
		this.#conversation = conversation;
		this.#sessionId = sessionId;
		this.#sessionFile = sessionFile;
		this.#notify = notify;
		this.#control = control;
		this.#options = {
			...options,
			inference: options.inference
				? {
						...structuredClone({ models: options.inference.models, policies: options.inference.policies }),
						compresserSession: options.inference.compresserSession,
						configured: options.inference.configured
							? {
									models: options.inference.configured.models,
									policies: structuredClone(options.inference.configured.policies),
								}
							: undefined,
					}
				: undefined,
		};
		this.#rawModels = rawModels;
		this.#localModelState = { prepared: !options.prepareModels, loadFailed: false };
	}

	static async create(
		options: HostOptions,
		notify: (notice: Notice) => void,
		control: AdapterControl,
		managedOptions?: Pick<
			RuntimeOptions,
			| "limits"
			| "profiles"
			| "cwdRoots"
			| "reservedSessionId"
			| "jobs"
			| "contextSources"
			| "observation"
			| "agentFacets"
			| "reopenGuard"
		>,
	): Promise<DurableAdapter> {
		const approval = resolveRuntimeApproval(options, managedOptions);
		const {
			profiles,
			contextSources,
			agentFacets,
			cwdRoots,
			selectionRoots,
			profileSelectionRoots,
			approvedHashes,
			approvalDescriptor,
			declarationDigest,
		} = approval;
		options = approval.options;
		const modelKeys = new Set<string>();
		for (const model of options.inference?.models ?? []) {
			if (
				!model.key ||
				modelKeys.has(model.key) ||
				!model.model ||
				!model.apiKey ||
				[model.maxTokens, model.contextWindow].some((n) => !Number.isSafeInteger(n) || n <= 0)
			)
				throw new Error("Invalid/duplicate finite inference model definition");
			try {
				const endpoint = new URL(model.endpoint);
				if (!["http:", "https:"].includes(endpoint.protocol))
					throw new Error("Unsupported inference endpoint");
			} catch (e) {
				if (e instanceof Error && e.message === "Unsupported inference endpoint") throw e;
				throw new Error("Invalid inference model definition endpoint URL");
			}
			modelKeys.add(model.key);
		}
		for (const policy of options.inference?.policies ?? []) {
			if (policy.modelKeys === null || policy.modelKeys.some((key) => !modelKeys.has(key)))
				throw new Error("Inference model policy is not allowlisted");
		}

		const reserved = managedOptions?.reservedSessionId;
		if (
			reserved !== undefined &&
			!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(reserved)
		)
			throw new Error("Invalid reserved Session identity");
		if (productStorageHeld(options.dataDir))
			throw new Error("Pakka product maintenance/restored execution is held");
		const sessionsDir = join(options.dataDir, "sessions");
		await mkdir(sessionsDir, { recursive: true });

		let sessionId: string;
		let storageDir: string;
		let sessionFile: string;

		const guard = managedOptions?.reopenGuard;
		if (
			guard &&
			(!options.reopenSessionFile ||
				!reserved ||
				typeof guard.check !== "function" ||
				typeof guard.validate !== "function")
		)
			throw Error("Managed reopen requires the exact original binding");
		const retained = guard?.retained && { ...guard.retained };
		let preOpenReopenEval: ReturnType<typeof evaluateManagedReopen> | undefined;
		let previewIdentity: string | undefined;
		const binding = () => {
			const file = lstatSync(sessionFile, { bigint: true });
			if (!file.isFile() || file.nlink !== 1n || realpathSync(sessionFile) !== sessionFile)
				throw Error("Reopen file identity mismatch");
			return hash([
				String(file.dev),
				String(file.ino),
				readFileSync(join(storageDir, "provenance.json"), "utf8"),
			]);
		};
		const checkGuard = () => {
			if (
				[storageDir, dirname(storageDir), dirname(dirname(storageDir))].some(productStorageHeld) ||
				binding() !== previewIdentity
			)
				throw Error("Reopen identity or maintenance changed");
			guard!.check();
		};
		if (options.reopenSessionFile !== undefined) {
			const file = realpathSync(options.reopenSessionFile);
			const inside = relative(realpathSync(sessionsDir), file);
			if (!inside || inside.startsWith("..") || isAbsolute(inside))
				throw new Error("Reopen must be a Pakka-owned session");

			if (!file.endsWith("/main.sqlite") && !file.endsWith("\\main.sqlite"))
				throw new Error("Reopen storage file identity must be main.sqlite");

			storageDir = dirname(file);
			// Refuse a live or unrecognised writer before probing. Never discover another claim on retry.
			const claim = join(storageDir, "pakka-writer.json");
			if (guard) {
				guard.check();
				if (
					file !== resolve(sessionsDir, reserved!, "main.sqlite") ||
					resolve(options.reopenSessionFile) !== file ||
					existsSync(join(storageDir, "pakka-maintenance.json"))
				)
					throw Error("Managed storage identity or maintenance mismatch");
				sessionFile = file;
				previewIdentity = binding();
			}
			if (retained) {
				const stat = lstatSync(claim);
				if (
					!stat.isFile() ||
					stat.nlink !== 1 ||
					stat.size > 4096 ||
					!Number.isSafeInteger(retained.pid) ||
					retained.pid <= 0 ||
					retained.pid > 2147483647 ||
					!readFileSync(claim).equals(Buffer.from(retained.original))
				)
					throw Error("Original writer identity changed");
				const parsed = JSON.parse(retained.original);
				if (
					parsed.schema !== "pakka.writer.v1" ||
					Object.keys(parsed).length !== 3 ||
					parsed.pid !== retained.pid ||
					parsed.nonce !== retained.nonce
				)
					throw Error("Original writer identity changed");
				assertExitedWriter(retained.pid);
			} else if (existsSync(claim))
				throw new Error("Pakka storage writer is locked; no implicit stale-claim recovery");
			const provPath = join(storageDir, "provenance.json");
			if (existsSync(provPath)) {
				try {
					const prov = JSON.parse(readFileSync(provPath, "utf8")) as ProvenanceData;
					if (resolve(prov.cwd) !== resolve(options.cwd))
						throw new Error("Reopen must match cwd and session provenance");
					if (prov.execution !== executionFingerprint(options.execution))
						throw new Error("Reopen execution configuration mismatch");
					sessionId = prov.sessionId;
				} catch (e) {
					if (e instanceof Error && e.message.startsWith("Reopen")) throw e;
					throw new Error("Reopen must match cwd and session provenance");
				}
			} else {
				throw new Error("Reopen must match cwd and session provenance");
			}
			if (reserved && sessionId !== reserved)
				throw new Error("Reserved Session identity does not match provenance");
			sessionFile = file;

			// Read-only pre-open approval check BEFORE acquiring writer claim or running any pi-durable recovery writes.
			await probeExistingStorage(storageDir);
			const inspected = await inspectStorageReadOnly(storageDir);
			if (!managedOptions) {
				if (inspected.runtime)
					throw new Error("Managed storage requires createRuntime; legacy bypass refused");
				const singleEval = evaluateSingleHostReopen(approvalDescriptor.profiles.default!);
				if (!singleEval.ok) throw new Error(singleEval.reason);
			} else {
				if (!inspected.runtime || inspected.runtime.sessionId !== sessionId)
					throw new Error("Managed runtime profile mismatch; explicit migration required");
				preOpenReopenEval = evaluateRuntimeReopen(inspected.runtime, approval);
				if (!preOpenReopenEval.ok) throw new Error(preOpenReopenEval.reason);
				if (guard) {
					checkGuard();
					await guard.validate("preview");
					checkGuard();
					if (retained)
						await releaseOriginalWriter(
							{ storageDir, expectedClaim: retained },
							{ original: retained.original, check: checkGuard },
						);
					checkGuard();
				}
			}
		} else {
			sessionId = reserved ?? randomUUID();
			storageDir = join(sessionsDir, sessionId);
			try {
				await mkdir(storageDir, { recursive: reserved === undefined });
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code === "EEXIST")
					throw new Error("Reserved storage exists; explicit reopen required");
				throw error;
			}
			const prov: ProvenanceData = {
				sessionId,
				cwd: resolve(options.cwd),
				...(options.execution ? { execution: executionFingerprint(options.execution) } : {}),
			};
			await writeFile(join(storageDir, "provenance.json"), JSON.stringify(prov), "utf8");
			sessionFile = join(storageDir, "main.sqlite");
		}

		const releaseWriter = await claimWriter(storageDir);
		let openedHarness: Harness | undefined;
		let openedStorage: SqliteStorage | undefined;
		let openedDatabase: OwnedSqlite | undefined;
		const facetSubscriptions: (() => void)[] = [];
		let codemodeSandbox: CodemodeSandbox | undefined;
		try {
			if (guard) {
				// Claim is held; the reader and host gates must finish before opening SQLite for write/recovery.
				checkGuard();
				await guard.validate("claimed");
				await probeExistingStorage(storageDir);
				const inspected = await inspectStorageReadOnly(storageDir);
				if (!inspected.runtime || inspected.runtime.sessionId !== sessionId)
					throw Error("Managed storage identity changed");
				preOpenReopenEval = evaluateRuntimeReopen(inspected.runtime, approval);
				if (!preOpenReopenEval.ok) throw Error(preOpenReopenEval.reason);
				checkGuard();
				if (existsSync(join(storageDir, "pakka-maintenance.json")))
					throw Error("Storage maintenance changed");
			}
			const storage = await openPersistentStorage(
				storageDir,
				options.reopenSessionFile !== undefined,
				(owner) => {
					openedDatabase = owner;
				},
				guard
					? () => {
							checkGuard();
							releaseWriter.verify();
						}
					: undefined,
			);
			openedStorage = storage;

			const rawModels = legacyModels(options, profiles);

			let adapterRef: DurableAdapter | undefined;

			const registry = createRegistry();
			const jobTasks: ManagedState["jobTasks"] = new Map();
			if ((managedOptions?.jobs?.length ?? 0) > 32)
				throw new Error("Too many approved backend job definitions");
			for (const source of managedOptions?.jobs ?? []) {
				if (
					!validKey(source.id) ||
					jobTasks.has(source.id) ||
					!Number.isSafeInteger(source.version) ||
					source.version < 1 ||
					typeof source.authorize !== "function" ||
					typeof source.run !== "function"
				)
					throw new Error("Invalid approved backend job definition");
				const definition = Object.freeze({
					id: source.id,
					version: source.version,
					authorize: source.authorize,
					run: source.run,
				});
				const task = backendJobTask(definition, (ref) => {
					if (!adapterRef) throw new Error("Backend not ready");
					adapterRef.#managedReady();
					adapterRef.#validateReference(ref);
				});
				jobTasks.set(definition.id, { definition, task });
			}
			registry.install(
				defineExtension({
					name: "pakka-runtime-tasks",
					tasks: [BackgroundAnchor, ...[...jobTasks.values()].map((item) => item.task)],
				}),
			);

			const routes = new Map<ConversationId, DurableAdapter>();
			const extensions = new Map<string, ReturnType<typeof defineExtension>>();
			const codemodeProfiles = [...profiles.entries()].filter(([, p]) => p.codemode?.enabled === true);
			if (codemodeProfiles.length > 0) {
				codemodeSandbox = new CodemodeSandbox();
				const inlineBudget = codemodeProfiles[0]?.[1].codemode?.inlineBudget;
				const cmExt = createCodemodeExtension({
					sandbox: codemodeSandbox,
					models: false,
					...(inlineBudget !== undefined ? { inlineBudget } : {}),
				});
				// Closed-inference invariant: zero pi.codemode.models.* tools may be registered.
				const leakedModelTools = (cmExt.tools ?? []).filter((t) => t.name.startsWith("pi.codemode.models."));
				if (leakedModelTools.length > 0) {
					await codemodeSandbox.close();
					throw new Error("Codemode closed-inference violation: model tools registered");
				}
				registry.install(cmExt);
			}
			for (const [id, profile] of profiles) {
				const extension = DurableAdapter.#extension(profile, routes, id, agentFacets);
				registry.install(extension);
				registry.install(DurableAdapter.#extension(profile, routes, id, [], profileBaseName(id)));
				extensions.set(id, extension);
			}
			for (const facet of agentFacets) {
				const publish = () => registry.install(DurableAdapter.#configuredFacet(facet, routes));
				publish();
				facetSubscriptions.push(
					agentFacetSource(facet).subscribe(() => {
						publish();
						for (const id of facet.profiles) {
							const extension = DurableAdapter.#extension(profiles.get(id)!, routes, id, agentFacets);
							registry.install(extension);
							extensions.set(id, extension);
						}
					}),
				);
			}
			const ext = extensions.get("default")!;

			let reopenModelsPrepared = !options.prepareModels;
			let reopenModelsFailed = false;
			if (options.prepareModels && options.reopenSessionFile !== undefined) {
				let cursor: Parameters<typeof storage.scanTasks>[2];
				let hasPendingTask = false;
				do {
					const page = await storage.scanTasks({ order: "ascending" }, 64, cursor, BACKGROUND_CONTEXT);
					if (page.items.some((task) => task.state.status !== "terminal")) {
						hasPendingTask = true;
						break;
					}
					cursor = page.next;
				} while (cursor);
				if (hasPendingTask) {
					try {
						const outcome = await options.prepareModels();
						reopenModelsPrepared = true;
						if (outcome === "unavailable") reopenModelsFailed = true;
						else if (outcome === undefined && options.modelCatalogReadiness?.() === "unavailable")
							reopenModelsFailed = true;
					} catch {
						reopenModelsPrepared = true;
						reopenModelsFailed = true;
					}
				}
			}

			const guardedModels: Models | (() => Models) =
				typeof options.models === "function"
					? () => primaryModelsGuard((options.models as () => Models)())
					: primaryModelsGuard(options.models ?? rawModels);

			const harness = await Harness.open(
				storage,
				{
					models: guardedModels,
					registry,
					// Preparation may report-and-continue an env error. The generation gate below explicitly blocks it.
					env: async ({ conversationId }) => {
						const route = routes.get(conversationId);
						try {
							return route ? (await route.#execution())?.native : undefined;
						} catch {
							return undefined;
						}
					},
					settings: {
						get documentRetentionMs() {
							return adapterRef && adapterRef.#boundedRecords ? 0 : undefined;
						},
						steeringMode: options.steeringMode ?? "one-at-a-time",
						// Batch model deltas independently of tool output and history reads.
						...(managedOptions ? { progress: { partialIntervalMs: 50 } } : {}),
						stream: { maxRetries: 0 },
						compaction: { enabled: false },
						retry: { enabled: false },
					},
					onReport: (report) => {
						if (!adapterRef) return;
						const decision = classifyDurableReport(report);
						if (decision.scope === "session") {
							adapterRef.#failSession(decision.error);
							return;
						}
						const targetRoute = [...routes.values()].find(
							(route) => String(route.#conversation.id) === decision.conversationId,
						);
						if (!targetRoute) {
							adapterRef.#failSession(decision.error);
							return;
						}
						if (decision.scope === "conversation") {
							targetRoute.markFailed(decision.error);
						}
					},
				},
				BACKGROUND_CONTEXT,
			);

			openedHarness = harness;
			const storedRuntime = await harness.snapshot(RuntimeDoc, BACKGROUND_CONTEXT);
			if (!managedOptions && storedRuntime)
				throw new Error("Managed storage requires createRuntime; legacy bypass refused");
			let conversation = await harness.root(BACKGROUND_CONTEXT, {
				agent: {
					model: modelReference(options),
					thinkingLevel: options.thinkingLevel,
					extensions:
						options.codemode?.enabled === true ? [ext, registry.snapshot().extension("codemode")!] : [ext],
					instructions: options.systemPrompt ?? undefined,
					cwd: options.cwd,
				},
				...(managedOptions
					? {
							init: async (tx: Parameters<Parameters<Harness["commit"]>[0]>[0], created: ConversationId) => {
								const state = await tx.doc(RuntimeDoc);
								state.sessionId = sessionId;
								if (managedOptions.limits !== undefined) state.limits = { ...managedOptions.limits };
								state.policyVersion = 0;
								const policy = await tx.doc(BudgetPolicyDoc);
								policy.bootstrapLimits = { ...state.limits };
								state.profiles = { ...approvedHashes };
								state.approvalDescriptor =
									approvalDescriptor as unknown as JsonRepresentation<ProfileApprovalDescriptor>;
								state.declarationDigest = declarationDigest;
								state.evolutionAudit = [];
								state.conversationCount = 1;
								state.resources.root = {
									key: "root",
									sessionId,
									conversationId: String(created),
									incarnation: randomUUID(),
									profile: "default",
								};
							},
						}
					: {}),
			});

			let savedRuntime = managedOptions ? await harness.snapshot(RuntimeDoc, BACKGROUND_CONTEXT) : undefined;
			if (managedOptions) {
				const expected = { ...approvedHashes };
				if (!savedRuntime || savedRuntime.sessionId !== sessionId) {
					await harness.close(BACKGROUND_CONTEXT);
					throw new Error("Managed runtime profile mismatch; explicit migration required");
				}
				const reopenEval = preOpenReopenEval ?? evaluateRuntimeReopen(savedRuntime, approval);
				if (!reopenEval.ok) {
					await harness.close(BACKGROUND_CONTEXT);
					throw new Error(reopenEval.reason);
				}
				const priorPolicy = await harness.snapshot(BudgetPolicyDoc, BACKGROUND_CONTEXT);
				if (!validBudgetLimits(savedRuntime.limits)) throw new Error("Invalid stored Session budget limits");
				if (savedRuntime.policyVersion === null) {
					if (priorPolicy) throw new Error("Legacy budget policy identity conflict");
				} else budgetHead(savedRuntime, priorPolicy);
				const addedProfiles = [...reopenEval.addedProfiles];
				const explicitLimits = managedOptions.limits;
				const bootstrapChanged =
					explicitLimits !== undefined &&
					hash(priorPolicy?.bootstrapLimits ?? savedRuntime.limits) !== hash(explicitLimits);
				const needsEvolutionCommit =
					reopenEval.upgradeLegacyDescriptor || reopenEval.declarationEvolved || addedProfiles.length > 0;
				if (!priorPolicy || bootstrapChanged || needsEvolutionCommit) {
					await harness.commit(async (tx) => {
						const state = await tx.doc(RuntimeDoc),
							policy = await tx.doc(BudgetPolicyDoc);
						if (state.policyVersion === null) {
							policy.bootstrapLimits = { ...state.limits };
							state.policyVersion = policy.version = 0;
						}
						if (addedProfiles.length || bootstrapChanged) {
							await recordBudgetChange(tx, state, policy, {
								source: "bootstrap",
								actorId: "bootstrap",
								requestId: `bootstrap-${policy.version + 1}`,
								reason: "Trusted bootstrap configuration changed",
								addedProfiles,
								limits: bootstrapChanged ? explicitLimits : state.limits,
							});
						}
						if (needsEvolutionCommit) {
							const prevDecl = state.declarationDigest ?? null;
							state.profiles = { ...expected };
							state.approvalDescriptor =
								approvalDescriptor as unknown as JsonRepresentation<ProfileApprovalDescriptor>;
							state.declarationDigest = declarationDigest;
							const audit = state.evolutionAudit ? [...state.evolutionAudit] : [];
							audit.push({
								seq: audit.length + 1,
								at: new Date().toISOString(),
								kind: reopenEval.upgradeLegacyDescriptor ? "legacy-upgraded" : "declaration-evolved",
								previousDeclarationDigest: prevDecl,
								nextDeclarationDigest: declarationDigest,
								addedProfiles,
							} as unknown as JsonRepresentation<RuntimeEvolutionAuditEntry>);
							state.evolutionAudit = audit;
						}
						if (bootstrapChanged) policy.bootstrapLimits = { ...explicitLimits };
					}, BACKGROUND_CONTEXT);
					savedRuntime = await harness.snapshot(RuntimeDoc, BACKGROUND_CONTEXT);
					if (!savedRuntime) throw new Error("Runtime policy initialization unavailable");
				}
				const activeRoot = savedRuntime.resources.root;
				if (!activeRoot) {
					await harness.close(BACKGROUND_CONTEXT);
					throw new Error("Managed root resource is missing");
				}
				const active = await harness.conversation(
					conversationId(activeRoot.conversationId),
					BACKGROUND_CONTEXT,
				);
				if (!active) {
					await harness.close(BACKGROUND_CONTEXT);
					throw new Error("Managed root Conversation is missing");
				}
				conversation = active;
			}

			const adapter = new DurableAdapter(
				harness,
				conversation,
				sessionId,
				sessionFile,
				notify,
				control,
				options,
				rawModels,
			);
			adapterRef = adapter;
			adapter.#releaseWriter = releaseWriter;
			adapter.#database = openedDatabase;
			adapter.#storage = storage;
			adapter.#routes = routes;
			adapter.#registry = registry;
			adapter.#facetSubscriptions = facetSubscriptions;
			adapter.#codemodeSandbox = codemodeSandbox;
			routes.set(conversation.id, adapter);
			if (managedOptions) {
				const hashes = { ...approvedHashes };
				adapter.#managed = {
					profiles,
					profileHashes: hashes,
					cwdRoots,
					selectionRoots,
					profileSelectionRoots,
					explicitCwdRoots: managedOptions.cwdRoots !== undefined,
					contextSources,
					agentFacets,
					jobTasks,
					modelState: { prepared: reopenModelsPrepared, loadFailed: reopenModelsFailed },
					state: savedRuntime!,
					closed: false,
				};
				const saved = (adapter.#savedPreview = new SavedPreview());
				const observation = harness.observeCommits({
					advance: (publication) => {
						adapter.#previewVersion++;
						// Only committed native writes establish archive changes. Live
						// hints can be coalesced or lost, and never establish continuity.
						if (publication.changes.some((c) => c.type === "entry" || c.type === "conversation"))
							saved.invalidate();
						for (const change of publication.changes)
							if (
								change.type === "document" &&
								change.kind === "change" &&
								change.record.kind === "pakka.runtime"
							)
								adapter.#managed!.state = change.value as RuntimeRecord;
					},
					end: () => {
						saved.invalidate();
						adapter.#savedPreview = undefined;
					},
				});
				adapter.#managed.unsubscribe = () => observation.detach();
			}

			for (const def of options.inference?.models ?? []) {
				const auxProviderId = "pakka-aux-" + hash(def.key).slice(0, 12);
				rawModels.setProvider(
					createProvider({
						id: auxProviderId,
						name: def.name ?? def.model,
						baseUrl: def.endpoint,
						auth: {
							apiKey: {
								name: "Aux API Key",
								resolve: async () => ({
									auth: { apiKey: def.apiKey, baseUrl: def.endpoint, headers: def.headers },
								}),
							},
						},
						api: { "openai-completions": lazyOpenAiCompletions },
						models: [
							{
								id: def.model,
								name: def.name ?? def.model,
								provider: auxProviderId,
								api: "openai-completions",
								baseUrl: def.endpoint,
								reasoning: def.reasoning ?? false,
								input: ["text"],
								cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
								contextWindow: def.contextWindow,
								maxTokens: def.maxTokens,
								compat: { maxTokensField: "max_tokens", supportsMidConvoSystemMessages: true },
							},
						],
					}),
				);
				const model = rawModels.getModel(auxProviderId, def.model);
				if (!model) throw new Error("Inference model unavailable");
				adapter.#inferenceModels.set(def.key, {
					model,
					apiKey: def.apiKey,
					headers: def.headers ? { ...def.headers } : undefined,
				});
			}

			if (managedOptions) {
				adapter.#options = await adapter.#conversationOptions(savedRuntime!.resources.root!);
				adapter.#lazyObservation = managedOptions.observation === "lazy";
			}
			await adapter.#initStream();
			await adapter.refreshCache();
			return adapter;
		} catch (error) {
			for (const unsubscribe of facetSubscriptions) unsubscribe();
			if (codemodeSandbox) await codemodeSandbox.close().catch(() => {});
			// A claim is released only after the known writer is closed; cleanup failure retains it.
			if (openedHarness) await openedHarness.close(BACKGROUND_CONTEXT);
			else if (openedStorage) await openedStorage.close(BACKGROUND_CONTEXT);
			await openedDatabase?.close();
			await releaseWriter();
			throw error;
		}
	}

	async #execution(): Promise<{ driver: ExecutionDriver; native: ExecutionEnv } | undefined> {
		const configuration = this.#options.execution;
		if (!configuration) return undefined;
		if (this.#disposed || this.#executionCleanup) throw new Error("Execution environment is closed");
		const ref =
			this.#managed &&
			Object.values(this.#managed.state.resources).find(
				(ref) => ref.conversationId === String(this.#conversation.id),
			);
		const target: ExecutionTarget = copy({
			sessionId: this.#sessionId,
			conversationId: String(this.#conversation.id),
			profile: ref?.profile ?? "default",
			...(ref ? { incarnation: ref.incarnation } : {}),
			cwd: this.#options.cwd,
		});
		const key = hash([configuration.id, target]);
		let pending = this.#executionPending.get(key);
		if (!pending) {
			pending = Promise.resolve().then(async () => {
				const driver = await configuration.open(target);
				const cleanup = driver?.cleanup;
				this.#executionOwners.add(
					typeof cleanup === "function"
						? () => cleanup.call(driver)
						: async () => {
								throw new Error("Execution driver ownership is unconfirmed: missing cleanup");
							},
				);
				if (
					!driver ||
					typeof driver.id !== "string" ||
					!driver.id ||
					driver.cwd !== target.cwd ||
					typeof cleanup !== "function"
				)
					throw new Error("Invalid or mismatched execution environment");
				return { driver, native: nativeExecutionEnvironment(driver) };
			});
			this.#executionPending.set(key, pending);
		}
		return pending;
	}
	async #closeExecution(): Promise<void> {
		if (!this.#executionCleanup)
			this.#executionCleanup = Promise.resolve().then(async () => {
				await Promise.allSettled([...this.#executionPending.values()]);
				const results = await Promise.allSettled(
					[...this.#executionOwners].map((close) => Promise.resolve().then(close)),
				);
				const failure = results.find((result) => result.status === "rejected");
				if (failure?.status === "rejected") throw failure.reason;
			});
		return this.#executionCleanup;
	}
	async #invokeExecutionTool<T>(
		api: ToolExecutionApi,
		context: Parameters<ExecutionEnv["exec"]>[2],
		nativeName: NativeExecutionTool | undefined,
		work: (scope: ToolInvocationScope) => Promise<T>,
	): Promise<T> {
		const run = this.activeRunScope ?? this.#control.runScope();
		return this.#control.invoke(run, async (invocation) => {
			const current = { api, active: true, signal: context.abortSignal };
			const taskKey = String(api.taskId);
			const taskEffect = { mutated: false, unconfirmed: false };
			this.#taskExecutionEffects.set(taskKey, taskEffect);
			const resources = new Set<() => Promise<void>>();
			const pending = new Set<Promise<unknown>>();
			let accepting = true;
			let operationFailed = false;
			const track = <R>(work: () => Promise<R>): Promise<R> => {
				const operation = Promise.resolve().then(work);
				pending.add(operation);
				void operation.then(
					() => pending.delete(operation),
					(error) => {
						if (!(error instanceof ExecutionAccessRevoked)) {
							operationFailed = true;
							taskEffect.unconfirmed = true;
							this.#unconfirmedExecutionEffects = true;
						}
						pending.delete(operation);
					},
				);
				return operation;
			};
			this.#nativeInvocations.set(invocation, current);
			const managedRef =
				this.#managed &&
				Object.values(this.#managed.state.resources).find(
					(entry) => entry.conversationId === String(api.conversationId),
				);
			const activeRef: ConversationRef = managedRef
				? { ...managedRef }
				: {
						key: "root",
						sessionId: this.#sessionId,
						conversationId: String(api.conversationId),
						incarnation: this.#sessionId,
						profile: "default",
					};
			bindToolInvocation(invocation, {
				target: activeRef,
				sessionId: activeRef.sessionId,
				conversationId: String(api.conversationId),
				callId: String(api.callId),
			});
			const check = () => {
				if (!current.active || this.#disposed || context.abortSignal?.aborted)
					throw new ExecutionAccessRevoked("Execution invocation is inactive");
				try {
					this.#control.checkInvocation(invocation);
				} catch {
					throw new ExecutionAccessRevoked("Execution invocation is stale");
				}
			};
			const admit = () => {
				check();
				if (!accepting) throw new Error("Execution invocation is closing");
			};
			executionScopes.set(invocation, async () => {
				admit();
				const env = await this.#execution();
				admit();
				if (!env) throw new Error("Execution environment is not configured");
				const access = boundExecutionAccess(
					env.driver,
					check,
					admit,
					track,
					context.abortSignal,
					resources,
					() => {
						taskEffect.mutated = true;
					},
				);
				return nativeName === "edit" || nativeName === "read"
					? nativeFileAccess(nativeName, access, env.driver.exists === undefined)
					: access;
			});
			try {
				return await currentTool.run(invocation, () => work(invocation));
			} finally {
				accepting = false;
				unbindToolInvocation(invocation);
				await Promise.allSettled([...pending]);
				current.active = false;
				executionScopes.delete(invocation);
				const closed = await Promise.allSettled([...resources].map((close) => Promise.resolve().then(close)));
				const failure = closed.find((result) => result.status === "rejected");
				if (failure?.status === "rejected") {
					taskEffect.unconfirmed = true;
					this.#unconfirmedExecutionEffects = true;
					this.markFailed(new Error("Execution resource closure is unconfirmed"));
					throw failure.reason;
				}
				if (operationFailed) {
					taskEffect.unconfirmed = true;
					this.#unconfirmedExecutionEffects = true;
					this.markFailed(new Error("Execution effects are unconfirmed"));
				}
			}
		});
	}

	static #registeredTool(
		tool: NonNullable<HostOptions["tools"]>[number],
		routes: Map<ConversationId, DurableAdapter>,
	) {
		validateToolDeclarationFields(tool);
		return defineTool({
			name: tool.name,
			description: tool.description,
			// The bootstrap tool schema is validated by Durable before execution.
			parameters: tool.parameters as Schema,
			replay: tool.replay ?? "unsafe",
			...(tool.callers ? { callers: [...tool.callers] } : {}),
			...(tool.deferred ? { deferred: true as const } : {}),
			...(tool.structuredOutputSchema ? { structuredOutputSchema: tool.structuredOutputSchema } : {}),
			execute: async (args, api, context) => {
				const adapter = routes.get(api.conversationId);
				if (!adapter || adapter.#disposed) throw new Error("Conversation authority is not bound");
				const result = await adapter.#invokeExecutionTool(api, context, undefined, (invocation) =>
					tool.execute(args as Record<string, unknown>, context.abortSignal, invocation),
				);
				const normalized = validateAndNormalizeToolResult(result, {
					limits: tool.outputLimits,
					structuredOutputSchema: tool.structuredOutputSchema,
				});
				return {
					output: [...normalized.output],
					...(normalized.structuredOutput !== undefined
						? {
								structuredOutput: normalized.structuredOutput as Parameters<
									typeof defineTool
								>[0] extends never
									? never
									: any,
							}
						: {}),
					...(normalized.details !== undefined ? { details: normalized.details as any } : {}),
					...(normalized.isError ? { isError: true } : {}),
				};
			},
		});
	}
	static #configuredFacet(facet: AgentFacet, routes: Map<ConversationId, DurableAdapter>) {
		const name = profileFacetName(facet.id);
		const status = facet.status();
		if (status.phase !== "ready") return defineExtension({ name });
		const source = agentFacetSource(facet);
		const { definition } = source;
		return defineExtension({
			name,
			...(definition.namespace
				? {
						namespace: {
							name: definition.namespace,
							description: definition.instructions || definition.id,
						},
					}
				: {}),
			tools: definition.tools.map((tool) =>
				DurableAdapter.#registeredTool(
					{
						...tool,
						execute(args, signal, scope) {
							source.check(status.generation);
							return tool.execute(args, signal, scope);
						},
					},
					routes,
				),
			),
			sections: definition.instructions
				? [section("facet-" + definition.id, () => definition.instructions, { tag: false })]
				: [],
		});
	}
	static #extension(
		options: HostOptions,
		routes: Map<ConversationId, DurableAdapter>,
		profile: string,
		facets: readonly AgentFacet[],
		name = profileExtensionName(profile),
	) {
		const active = facets
			.filter(
				(facet) =>
					facet.profiles.includes(profile) &&
					facet.status().phase === "ready" &&
					(agentFacetSource(facet).definition.defaultAdmission ?? "enabled") === "enabled",
			)
			.map((facet) => {
				const source = agentFacetSource(facet),
					generation = facet.status().generation;
				return { definition: source.definition, check: () => source.check(generation) };
			});
		const hasDeferredTools =
			(options.tools ?? []).some((t) => t.deferred === true) ||
			facets.some(
				(f) =>
					f.profiles.includes(profile) &&
					agentFacetSource(f).definition.tools.some((t) => t.deferred === true),
			);
		const toolSearchRegistration = hasDeferredTools
			? [
					defineTool({
						name: "tool_search",
						description: "Search and load deferred tools admitted for this conversation.",
						parameters: {
							type: "object",
							properties: {
								query: {
									type: "string",
									description: "Keywords matching deferred tool names or descriptions",
								},
								limit: { type: "integer", minimum: 1, maximum: 16 },
							},
							required: ["query"],
							additionalProperties: false,
						} as Schema,
						replay: "safe",
						callers: ["model"],
						execute: async (rawArgs, api) => {
							const adapter = routes.get(api.conversationId);
							if (!adapter || adapter.#disposed) throw new Error("Conversation authority is not bound");
							const args = rawArgs as { query?: unknown; limit?: unknown };
							const query = typeof args.query === "string" ? args.query : "";
							const limit = typeof args.limit === "number" ? args.limit : 16;
							return adapter.#executeToolSearch(api.conversationId, query, limit);
						},
					}),
				]
			: [];
		const contributedTools = active.flatMap(({ definition, check }) =>
			definition.tools.map((tool): NonNullable<HostOptions["tools"]>[number] => ({
				...tool,
				execute(args, signal, scope) {
					check();
					// Admission is checked once here. Accepted work retains its own service/Runtime lifecycle.
					return tool.execute(args, signal, scope);
				},
			})),
		);
		const resolveAdapter = (id: ConversationId) => {
			const adapter = routes.get(id);
			if (!adapter || adapter.#disposed) throw new Error("Conversation authority is not bound");
			return adapter;
		};
		const factories = {
			read: createReadTool,
			write: createWriteTool,
			edit: createEditTool,
			bash: createBashTool,
			powershell: () =>
				createPowerShellTool({
					programs: options.execution?.powershellPrograms
						? [...options.execution.powershellPrograms]
						: undefined,
				}),
		};
		const nativeTools = (options.execution?.tools ?? []).map((name) => {
			const tool = factories[name]();
			return defineTool<Schema>({
				...tool,
				...(name === "edit" || name === "write" ? { subject: fileSubject } : {}),
				execute: async (args, api, context) => {
					const adapter = resolveAdapter(api.conversationId);
					return adapter.#invokeExecutionTool(api, context, name, async (invocation) => {
						const access = await executionFor(invocation);
						const env = nativeExecutionEnvironment({
							...access,
							cleanup: async () => {
								throw new Error("Execution cleanup belongs to the host");
							},
						});
						const input = nativeToolInput(name, args);
						return tool.execute(input as never, { ...api, env }, context);
					});
				},
			});
		});
		return defineExtension({
			name,
			tools: [
				...toolSearchRegistration,
				...nativeTools,
				...[...(options.tools ?? []), ...contributedTools].map((tool) =>
					DurableAdapter.#registeredTool(tool, routes),
				),
			],
			sections: [
				...(options.systemPrompt ? [section("system", () => options.systemPrompt, { tag: false })] : []),
				...active.flatMap(({ definition }) =>
					definition.instructions
						? [section("facet-" + definition.id, () => definition.instructions, { tag: false })]
						: [],
				),
			],
			hooks: [
				hook(GenerationTask, {
					beforeRequest: async (_request, api, context) => {
						let adapter: DurableAdapter | undefined;
						try {
							adapter = resolveAdapter(api.conversationId);
							return await adapter.#preparePrimary(
								api.taskId,
								profile,
								context.abortSignal,
								active.map((f) => f.check),
							);
						} catch (error) {
							adapter?.markFailed(error instanceof Error ? error : new Error("Primary attempt unavailable"));
							return { block: "Primary request unavailable" };
						}
					},
					beforeProviderRequest: async ({ payload, model }, api) => {
						const adapter = routes.get(api.conversationId);
						if (adapter) {
							const gate = adapter.#primaryGate;
							if (gate?.taskId === api.taskId) return { payload: await gate.gate.payload(payload, model) };
						}
						return undefined;
					},
					afterResponse: async (message, api) => {
						const adapter = routes.get(api.conversationId);
						if (adapter && adapter.#primaryGate?.taskId === api.taskId) adapter.#primaryGate = undefined;
						if (message.stopReason === "error" && adapter)
							adapter.#notify({
								type: "generation_error",
								id: adapter.#primary,
								reason: message.errorMessage ?? "Provider failed",
							});
					},
				}),
			],
		});
	}

	static async createManaged(
		options: RuntimeOptions,
		notify: (notice: Notice) => void,
		control: AdapterControl,
	): Promise<{ readonly adapter: DurableAdapter; readonly port: ManagedAdapterPort }> {
		const adapter = await DurableAdapter.create(options, notify, control, options);
		return Object.freeze({ adapter, port: adapter.#managedPort() });
	}
	#managedReady(): ManagedState {
		const managed = this.#managed;
		if (!managed || managed.closed || managed.failure)
			throw new Error("Runtime is " + (managed?.failure ?? "closed/unmanaged"));
		return managed;
	}
	async #mountContext(
		profile: string,
		signal?: AbortSignal,
		refresh?: {
			sources: readonly RuntimeContextSource[];
			check: () => void;
		},
	) {
		const sources =
			refresh?.sources ?? this.#managed?.contextSources.filter((source) => source.profiles.includes(profile));
		if (!sources?.length) return;
		const id = this.#conversation.id;
		const target = Object.values(this.#managedReady().state.resources).find(
			(ref) => ref.conversationId === String(id),
		);
		if (!target || target.profile !== profile)
			throw new RequestPreparationBlockedError("Context Conversation unavailable");
		const ref = copy(target),
			cwd = this.#options.cwd;
		const guard = () => {
			this.#validateReference(ref);
			if (this.#disposed || this.#options.cwd !== cwd || signal?.aborted)
				throw new RequestPreparationBlockedError("Context scope changed");
			refresh?.check();
		};
		// Acquire the slot synchronously, including when a refresh selects just one source.
		const skills = this.#selectedSkills;
		return this.#contextSlots.mount(
			sources,
			Object.freeze({
				target: ref,
				cwd,
				signal,
				...(skills !== undefined ? { skills: copy(skills) } : {}),
			}),
			guard,
		);
	}

	async #refreshContextSources(
		raw: ConversationRef,
		options: ContextRefreshOptions,
	): Promise<ContextRefreshResult> {
		const ref = copy(raw);
		const { check, scope, eager = false, signal } = options;
		const local = currentTool.getStore();
		const authorize = () => {
			runSyncContextCheck(() => this.#validateReference(ref), check);
			if (
				signal?.aborted ||
				this.#disposed ||
				this.#failedReason ||
				this.#closingObservations ||
				(local && local !== scope)
			)
				throw new MutationDenied("Context refresh scope unavailable");
			if (scope !== undefined) {
				this.#control.checkInvocation(scope);
				if (hash(invocationFor(scope).target) !== hash(ref))
					throw new MutationDenied("Foreign tool invocation");
			}
		};
		authorize();
		const approved = this.#managedReady().contextSources.filter(
			(source) => source.refresh === "explicit" && source.profiles.includes(ref.profile),
		);
		const ids = options.sourceIds ?? approved.map((source) => source.id);
		if (!Array.isArray(ids) || typeof eager !== "boolean" || new Set(ids).size !== ids.length)
			throw new MutationDenied("Invalid context refresh selection");
		const sources = approved.filter((source) => ids.includes(source.id));
		if (sources.length !== ids.length) throw new MutationDenied("Unknown or non-explicit context source");
		authorize();
		this.#contextSlots.invalidate(sources);
		try {
			const mounted = eager
				? await this.#mountContext(ref.profile, signal, { sources, check: authorize })
				: undefined;
			mounted?.check();
			authorize();
			return copy({
				status: "refreshed" as const,
				sourceIds: sources.map((source) => source.id),
				slots: mounted?.slots ?? [],
			});
		} catch {
			return Object.freeze({ status: "failed", reason: "unavailable" });
		}
	}

	#validateReference(ref: ConversationRef): void {
		const managed = this.#managedReady();
		const current = managed.state.resources[ref.key];
		if (!current || hash(current) !== hash(ref)) throw new Error("Stale or foreign Conversation reference");
	}
	async #conversationOptions(ref: ConversationRef): Promise<HostOptions> {
		this.#validateReference(ref);
		const managed = this.#managedReady(),
			profile = managed.profiles.get(ref.profile)!;
		const conversation = await this.#harness.conversation(
			conversationId(ref.conversationId),
			BACKGROUND_CONTEXT,
		);
		if (!conversation) throw new Error("Managed Conversation is missing");
		const agent = await conversation.agent(BACKGROUND_CONTEXT);
		const directory = await this.#harness.snapshot(
			ConversationDirectoryDoc,
			conversationId(ref.conversationId),
			BACKGROUND_CONTEXT,
		);
		this.#validateReference(ref);
		if (!acceptsStoredModel(profile, managed.profiles, agent.model))
			throw new Error("Stored model is not approved");
		const selected = agent.model
			? profile.models
				? modelKey({ provider: agent.model.provider, id: agent.model.modelId })
				: agent.model.modelId
			: "";
		return {
			...profile,
			model: selected,
			thinkingLevel: agent.thinkingLevel,
			cwd: conversationDirectory(agent.cwd, directory?.cwd, managed.selectionRoots),
		};
	}
	async #budgetRead<T>(check: () => void, read: () => Promise<T>): Promise<T> {
		this.#managedReady();
		checkAuthority(check);
		try {
			const result = await read();
			this.#managedReady();
			checkAuthority(check);
			return copy(result);
		} catch (error) {
			if (!(error instanceof MutationDenied)) this.storageUnknown("Runtime budget read unavailable");
			throw error;
		}
	}
	#budgetPolicy(check: () => void): Promise<RuntimeBudgetSnapshot> {
		return this.#budgetRead(check, () =>
			this.#persist(async (tx) => {
				const state = await tx.doc(RuntimeDoc),
					policy = await tx.doc(BudgetPolicyDoc);
				budgetHead(state, policy);
				checkAuthority(check);
				return {
					version: policy.version,
					limits: { ...state.limits },
					budget: { ...state.budget },
					conversationCount: state.conversationCount,
				};
			}),
		);
	}
	async #changeBudget(raw: RuntimeBudgetChange, check: () => void): Promise<RuntimeBudgetReceipt> {
		this.#managedReady();
		checkAuthority(check);
		if (
			!raw ||
			Object.keys(raw).sort().join(",") !== "actorId,expectedVersion,limits,reason,requestId" ||
			!validKey(raw.actorId) ||
			!validKey(raw.requestId) ||
			!Number.isSafeInteger(raw.expectedVersion) ||
			raw.expectedVersion < 0 ||
			!validBudgetLimits(raw.limits) ||
			typeof raw.reason !== "string" ||
			raw.reason.length > 512 ||
			/[\x00-\x1f\x7f]/.test(raw.reason)
		)
			throw new BudgetChangeRefusedError("INVALID_REQUEST", "Invalid budget policy change");
		const input = copy(raw),
			key = hash([input.actorId, input.requestId]),
			fingerprint = hash(input);
		const receipt = await this.#persist(async (tx) => {
			this.#managedReady();
			const state = await tx.doc(RuntimeDoc),
				policy = await tx.doc(BudgetPolicyDoc);
			budgetHead(state, policy);
			const request = await tx.doc(BudgetRequestDoc, key, null);
			checkAuthority(check);
			if (request.version > 0) {
				if (request.fingerprint !== fingerprint)
					throw new BudgetChangeRefusedError("CONFLICT", "Budget request identity conflict");
				const row = await tx.doc(BudgetHistoryDoc, String(request.version), null);
				if (
					!row.receipt ||
					row.receipt.version !== request.version ||
					row.receipt.source !== "management" ||
					row.receipt.actorId !== input.actorId ||
					row.receipt.requestId !== input.requestId
				)
					throw new Error("Budget receipt identity unavailable");
				checkAuthority(check);
				return storedJson<RuntimeBudgetReceipt>(row.receipt);
			}
			if (input.expectedVersion !== policy.version)
				throw new BudgetChangeRefusedError("CONFLICT", "Budget policy version conflict");
			const result = await recordBudgetChange(tx, state, policy, {
				...input,
				source: "management",
				addedProfiles: [],
			});
			request.version = result.version;
			request.fingerprint = fingerprint;
			checkAuthority(check);
			return result;
		});
		checkAuthority(check);
		return copy(receipt);
	}
	#budgetReceipt(
		raw: Pick<RuntimeBudgetChange, "actorId" | "requestId">,
		check: () => void,
	): Promise<RuntimeBudgetReceipt | null> {
		return this.#budgetRead(check, async () => {
			if (
				!raw ||
				Object.keys(raw).sort().join(",") !== "actorId,requestId" ||
				!validKey(raw.actorId) ||
				!validKey(raw.requestId)
			)
				throw new MutationDenied("Invalid budget receipt identity");
			const identity = copy(raw);
			const request = await this.#harness.snapshot(
				BudgetRequestDoc,
				hash([identity.actorId, identity.requestId]),
				BACKGROUND_CONTEXT,
			);
			if (!request) return null;
			if (!Number.isSafeInteger(request.version) || request.version < 1)
				throw new Error("Budget request identity unavailable");
			const row = await this.#harness.snapshot(BudgetHistoryDoc, String(request.version), BACKGROUND_CONTEXT);
			if (
				!row?.receipt ||
				row.receipt.version !== request.version ||
				row.receipt.source !== "management" ||
				row.receipt.actorId !== identity.actorId ||
				row.receipt.requestId !== identity.requestId
			)
				throw new Error("Budget receipt identity unavailable");
			return row.receipt;
		});
	}
	#budgetHistory(raw: RuntimeBudgetQuery, check: () => void): Promise<RuntimeBudgetPage> {
		return this.#budgetRead(check, async () => {
			if (
				!raw ||
				Object.keys(raw).some((key) => !["limit", "beforeVersion"].includes(key)) ||
				(raw.beforeVersion !== undefined &&
					(!Number.isSafeInteger(raw.beforeVersion) || raw.beforeVersion < 1))
			)
				throw new MutationDenied("Invalid budget history query");
			const limit = raw.limit ?? 50,
				before = raw.beforeVersion;
			if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100)
				throw new MutationDenied("Invalid budget history limit");
			const policy = await this.#harness.snapshot(BudgetPolicyDoc, BACKGROUND_CONTEXT);
			if (!policy || !Number.isSafeInteger(policy.version) || policy.version < 0)
				throw new Error("Budget history identity unavailable");
			let version = Math.min(policy.version, before === undefined ? policy.version : before - 1);
			const items: RuntimeBudgetReceipt[] = [];
			for (; version > 0 && items.length < limit; version--) {
				const row = await this.#harness.snapshot(BudgetHistoryDoc, String(version), BACKGROUND_CONTEXT);
				if (!row?.receipt || row.receipt.version !== version)
					throw new Error("Budget history row unavailable");
				items.push(row.receipt);
			}
			return { items, ...(version > 0 ? { nextBeforeVersion: version + 1 } : {}) };
		});
	}
	async #primaryProof(
		tx: Tx,
		ref: ConversationRef,
		query: PrimaryWorkQuery,
		route: DurableAdapter | undefined,
	) {
		const id = conversationId(ref.conversationId);
		const latest = (await tx.doc(PrimaryIndexDoc, primaryKey(id, "latest"), null)).workId;
		const find = async (kind: "continuation" | "receipt", value: string) =>
			(await tx.doc(PrimaryIndexDoc, primaryKey(id, kind, value), null)).workId;
		const workId =
			query.workId ??
			(query.continuationId
				? await find("continuation", query.continuationId)
				: query.receiptId
					? await find("receipt", query.receiptId)
					: latest);
		if (!workId) return null;
		const doc = (await tx.doc(PrimaryWorkDoc, workId, null)).value;
		if (!doc || doc.workId !== workId) return null;
		const work = storedJson<WorkRecord>(doc);
		const { inputs, toolGroups, attempts } = work;
		if (
			(query.receiptId && !inputs.some((i) => i.receiptId === query.receiptId)) ||
			(query.continuationId && !work.continuations.some((c) => c.continuationId === query.continuationId))
		)
			return null;
		const original = await tx.submission(Number(inputs[0]!.submissionId) as SubmissionId);
		if (
			!original ||
			original.conversationId !== id ||
			original.type !== "input" ||
			String(original.entry) !== work.first
		)
			return null;
		const state = await tx.doc(RuntimeDoc);
		if (hash(state.resources[ref.key]) !== hash(ref)) throw new MutationDenied("Stale work target");
		const live = await tx.doc(LiveDoc, id);
		const pending = (await tx.doc(InboxDoc, id)).items.length;
		const leaf = await tx.latestEntryId(id);
		const continuations: PrimaryWork["continuations"][number][] = [];
		for (const c of work.continuations) {
			const sub = await tx.submission(Number(c.submissionId) as SubmissionId);
			continuations.push({
				continuationId: c.continuationId,
				cut: c.cut,
				status: sub?.type === "continue" && sub.conversationId === id ? sub.status : "unknown",
			});
		}
		const last = attempts.at(-1);
		const unknown = attempts.some(unresolved);
		let reason: PrimaryWork["eligibility"]["reason"] = "settled";
		let status: PrimaryWork["eligibility"]["status"] = "denied";
		if (unknown) reason = "unresolved";
		else if (pending) reason = "queue";
		else if (live.run || (route && route.#run)) reason = "active";
		else if (latest !== workId) reason = "stale";
		else if (last?.status === "response" && (continuations.at(-1)?.status ?? original.status) === "done")
			reason = "settled";
		else if (!last || !route || route.#disposed || route.#failedReason) reason = "unavailable";
		else if (!work.managed || !toolGroups.every((g) => g.complete)) reason = "incomplete";
		else if (
			last &&
			live.runFailure &&
			String(live.runFailure.taskId) === last.taskId &&
			isDeepStrictEqual(live.runFailure.inputs.map(String), work.runInputs) &&
			original.status === "unanswered"
		) {
			reason = "stale";
			const blocked =
				last.status === "local-refusal" && live.runFailure.reason === "blocked" && String(leaf) === work.leaf;
			const terminal =
				live.runFailure.reason === "model_error" &&
				String(live.runFailure.first) === work.first &&
				leaf &&
				(await primaryErrorTail(tx, id, work, last, leaf));
			if (blocked || terminal) {
				// A failed reduced-output setup cannot erase the earlier refusal and
				// grant a new attempt with the original, oversized output settings.
				const holds = primaryHolds(work);
				if (!Object.keys(holds).length) {
					reason = "local-refusal";
					status = "continue";
				} else {
					reason = "unavailable";
					try {
						const current = route.#primaryRoute();
						if (!Object.hasOwn(holds, current.route)) {
							reason = "route-changed";
							status = "continue";
						} else if (current.policy.encoding && holds[current.route]) {
							reason = "input-limit";
							status = "cut";
						}
					} catch {
						/* Preserve the earlier rejection when the route is unavailable. */
					}
				}
			}
		} else if (String(leaf) !== work.leaf) reason = "stale";
		let source: string | null = null;
		if (status !== "denied" && route) {
			try {
				const current = route.#primaryRoute();
				current.check();
				source = hash([current.route, current.policy, current.generation ?? null]);
			} catch {
				reason = "unavailable";
				status = "denied";
			}
		}
		const eligibility = { status, reason };
		const revision = hash([ref, work, leaf ?? null, continuations, eligibility, source]);
		const result: PrimaryWork = {
			workId,
			revision,
			inputs,
			toolGroups,
			attempts,
			continuations,
			eligibility,
			unresolved: unknown,
		};
		return { result, work };
	}
	#workGuard(ref: ConversationRef, check: () => void) {
		return () => runSyncContextCheck(() => this.#validateReference(ref), check);
	}
	async #primaryWork(ref: ConversationRef, query: PrimaryWorkQuery, check: () => void) {
		ref = copy(ref);
		query = copy(query);
		const guard = this.#workGuard(ref, check);
		guard();
		if (
			!query ||
			Object.keys(query).some((k) => !["receiptId", "workId", "continuationId"].includes(k)) ||
			!Object.values(query).every(validKey)
		)
			throw Error("Invalid work query");
		const route = this.#routes.get(conversationId(ref.conversationId));
		// Even an absent receipt is read-only: tx.doc can initialize absent documents. Abort the read transaction even
		// on success, so a negative lookup never allocates an index or wakes a run.
		const completed = new MutationDenied("Read-only primary proof");
		let result: PrimaryWork | null = null;
		try {
			await this.#harness.commit(async (tx) => {
				const proof = await this.#primaryProof(tx, ref, query, route);
				result = proof ? copy(proof.result) : null;
				throw completed;
			}, BACKGROUND_CONTEXT);
		} catch (error) {
			if (error !== completed) throw error;
		}
		guard();
		return result;
	}
	async #continuePrimary(
		ref: ConversationRef,
		input: PrimaryContinuation,
		check: () => void,
	): Promise<PrimaryWork> {
		ref = copy(ref);
		input = copy(input);
		const guard = this.#workGuard(ref, check);
		guard();
		if (
			!input ||
			!validKey(input.continuationId) ||
			!validKey(input.workId) ||
			!validKey(input.revision) ||
			typeof input.principal !== "string" ||
			!input.principal.trim() ||
			input.principal.length > 256 ||
			(input.cut !== undefined && input.cut !== true) ||
			Object.keys(input).some(
				(key) => !["workId", "continuationId", "principal", "cut", "revision"].includes(key),
			)
		)
			throw Error("Invalid continuation");
		const id = conversationId(ref.conversationId);
		const route = this.#routes.get(id);
		if (!route || route.#disposed || route.#failedReason) throw Error("Conversation not attached");
		const source = route.#primaryRoute();
		const current = () => {
			guard();
			source.check();
		};
		const { continuationId, workId, principal, revision } = input;
		let owner = false;
		const key = primaryKey(id, "continuation", continuationId);
		try {
			await this.#persist(async (tx) => {
				checkAuthority(current);
				const proof = await this.#primaryProof(tx, ref, { workId }, route);
				if (!proof) throw new MutationDenied("Missing primary work");
				const { result } = proof;
				const index = await tx.doc(PrimaryIndexDoc, key, null);
				if (index.workId) {
					if (
						index.workId !== workId ||
						!proof.work.continuations.some(
							(c) =>
								c.continuationId === continuationId &&
								c.principal === principal &&
								c.revision === revision &&
								c.cut === !!input.cut,
						)
					)
						throw new MutationDenied("Continuation identity conflict");
					return;
				}
				if (result.eligibility.status !== (input.cut ? "cut" : "continue") || result.revision !== revision)
					throw new MutationDenied("Continuation unavailable");
				const record = (await tx.doc(PrimaryWorkDoc, workId, null)).value!;
				checkAuthority(current);
				owner = true;
				route.#continuationGuards.set(continuationId, current);
				const submission = await route.#conversation.admit(tx, {
					type: "continue",
					requestId: "pakka.primary." + continuationId,
				});
				const holds = primaryHolds(proof.work);
				const target = input.cut ? (holds[source.route] ?? null) : null;
				if (input.cut ? !target : Object.hasOwn(holds, source.route))
					throw new MutationDenied("Rejection constraint changed");
				record.holds = holds;
				delete record.hold;
				record.continuations.push({
					continuationId,
					submissionId: String(submission),
					principal,
					revision,
					cut: !!input.cut,
					target,
					...(input.cut ? { cutRoute: source.route } : {}),
				});
				index.workId = workId;
				checkAuthority(current);
			});
		} catch (error) {
			if (owner && route.#continuationGuards.get(continuationId) === current)
				route.#continuationGuards.delete(continuationId);
			throw error;
		}
		guard();
		const result = await this.#primaryWork(ref, { workId, continuationId }, check);
		if (!result) throw Error("Continuation result unavailable");
		return result;
	}

	async #retryRead<T>(check: () => void, read: (tx: Tx) => Promise<T>): Promise<T> {
		checkAuthority(check);
		const rollback = new MutationDenied("read retry evidence");
		let result: T;
		try {
			await this.#harness.commit(async (tx) => {
				result = copy(await read(tx));
				throw rollback;
			}, BACKGROUND_CONTEXT);
		} catch (error) {
			if (error !== rollback) throw error;
		}
		checkAuthority(check);
		return result!;
	}
	#retryTimers = new Map<ConversationId, ReturnType<typeof setTimeout>>();
	#retrySchedule(id: ConversationId, delay = 0) {
		if (!this.#managed || this.#managed.closed || this.#disposed) return;
		clearTimeout(this.#retryTimers.get(id));
		const timer = setTimeout(
			() => {
				if (this.#retryTimers.get(id) === timer) {
					this.#retryTimers.delete(id);
					void this.#retryWake(id).catch(() => {});
				}
			},
			Math.max(0, Math.min(delay, 2_147_000_000)),
		);
		timer.unref();
		this.#retryTimers.set(id, timer);
	}
	async #retryWake(id: ConversationId) {
		const managed = this.#managedReady();
		const target = Object.values(managed.state.resources).find((r) => r.conversationId === String(id));
		if (!target) return;
		const check = () => {
			this.#managedReady();
			this.#validateReference(target);
		};
		const pending = await this.#retryRead(check, async (tx) => {
			const { workId } = await tx.doc(PrimaryIndexDoc, primaryKey(id, "latest"), null);
			const retry = workId ? (await tx.doc(PrimaryWorkDoc, workId, null)).value?.retry : null;
			const chain = retry?.chains.at(-1);
			if (!retry || !chain || chain.stopped || chain.due === null || chain.pending) return;
			return { workId, generationId: chain.generationId, principal: retry.principal, due: chain.due };
		});
		if (!pending) return;
		const remaining = pending.due - Date.now();
		if (remaining > 0) {
			this.#retrySchedule(id, remaining);
			return;
		}
		const route = this.#routes.get(id);
		if (!route) return;
		await route.#prepareModels();
		const result = await this.#retryDecision(
			pending.principal,
			{
				kind: "action",
				target,
				workId: pending.workId,
				generationId: pending.generationId,
				requestId: "timer-" + pending.generationId,
				action: "now",
				revision: "timer",
			},
			false,
			check,
			true,
		);
		if (result === "unknown") this.#retrySchedule(id, 250);
	}
	#retryPort(): RetryPort {
		const port: RetryPort = {
			attach: (check) => {
				const m = this.#managedReady();
				if (m.retryAuthority) return;
				m.retryAuthority = check;
				m.retryWake = (id, delay) => this.#retrySchedule(id, delay);
				for (const id of this.#routes.keys()) this.#retrySchedule(id);
			},
			settings: async (principal, target, check) => {
				const ref = target && copy(target);
				return this.#retryRead(target ? this.#workGuard(ref!, check) : check, async (tx) => {
					const saved = await tx.doc(RetryPolicyDoc, retrySettingsKey(principal, ref), null);
					return {
						policy: storedJson<RetryPolicy>(saved.policy ?? retryDefault),
						revision: saved.revision,
						source: !saved.policy ? "default" : !target || saved.personal ? "personal" : "conversation",
					} as const;
				});
			},
			read: (principal, target, entries, check) => {
				const ref = copy(target),
					keys = copy(entries);
				if (
					keys.length > 64 ||
					!keys.every(
						(v) => typeof v === "string" && /^[1-9][0-9]*$/.test(v) && Number.isSafeInteger(Number(v)),
					)
				)
					throw new MutationDenied("Invalid retry anchors");
				return this.#retryRead(this.#workGuard(ref, check), async (tx) => {
					const id = conversationId(ref.conversationId);
					const latest = (await tx.doc(PrimaryIndexDoc, primaryKey(id, "latest"), null)).workId;
					const works = new Set<string>(latest ? [latest] : []);
					for (const key of keys) {
						const entry = await tx.entry(Number(key) as EntryId);
						if (!entry || entry.conversationId !== id) continue;
						const index =
							entry.kind === AssistantEntry.kind && entry.byTaskId !== undefined
								? retryIndexKey(id, "task", String(entry.byTaskId))
								: retryIndexKey(id, "entry", key);
						const { workId } = await tx.doc(PrimaryIndexDoc, index, null);
						if (workId) works.add(workId);
					}
					const items: RetryTarget[] = [];
					let current: RetryTarget | null = null,
						truncated = false;
					for (const workId of works) {
						const raw = (await tx.doc(PrimaryWorkDoc, workId, null)).value;
						if (!raw?.retry) continue;
						const work = storedJson<WorkRecord>(raw);
						const chains = work.retry!.chains;
						for (const chain of [...chains].reverse()) {
							if (!chain.steps.length || (chain.steps.length === 1 && chain.steps[0]!.state === "done"))
								continue;
							const active = workId === latest && chain === chains.at(-1);
							const row = await this.#retryFacts(tx, ref, work, chain, principal, active);
							if (active) current = row;
							if (
								keys.includes(row.inputEntryId) ||
								row.attempts.some((a) => a.entryId && keys.includes(a.entryId))
							) {
								if (items.length < 64) items.push(row);
								else truncated = true;
							}
						}
					}
					return { now: Date.now(), current, items, truncated };
				});
			},
			decide: (principal, change, lookup, check) =>
				this.#retryDecision(principal, copy(change), lookup, check, false),
		};
		return Object.freeze(port);
	}
	async #retryFacts(
		tx: Tx,
		ref: ConversationRef,
		work: WorkRecord,
		chain: RetryChain,
		principal: string,
		active: boolean,
	): Promise<RetryTarget> {
		const id = conversationId(ref.conversationId),
			last = chain.steps.at(-1)!,
			owner = work.retry!;
		const route = this.#routes.get(id);
		// A durable start proves a counted attempt, not a live writer. Reopening
		// loses both the local dispatch gate and any unpublished continuation.
		const attempts: RetryTarget["attempts"] = [];
		for (const step of chain.steps.slice(-32)) {
			const committed = await storedStep(tx, id, step);
			const state =
				step.state === "started" && (!route || String(route.#primaryGate?.taskId) !== step.taskId)
					? "unknown"
					: step.state;
			attempts.push({
				trigger: step.trigger,
				attemptId: step.attemptId,
				entryId: committed?.entryId ?? null,
				state,
				reason: state === "done" || state === "started" ? null : step.reason,
			});
		}
		const automatic = chain.steps.filter((s) => s.trigger === "automatic").length,
			limit = retriesAllowed(chain.policy);
		const lostPending = chain.pending && (!route || !route.#continuationGuards.has(chain.pending.id));
		const latest = attempts.at(-1)!;
		const item: RetryTarget = {
			workId: work.workId,
			generationId: chain.generationId,
			revision: hash([work.workId, chain]),
			inputEntryId: work.first,
			receiptId: principal === owner.principal ? work.inputs[0]!.receiptId : null,
			state: lostPending
				? "unknown"
				: chain.pending || latest.state === "started"
					? "running"
					: last.state === "failed" && chain.stopped
						? "stopped"
						: latest.state,
			reason: lostPending ? "unknown" : latest.reason,
			retries: chain.steps.length - 1,
			automatic,
			limit,
			actions: [],
			dueAt: null,
			attempts,
			truncated: chain.steps.length > 32,
		};
		if (
			!active ||
			last.state !== "failed" ||
			chain.pending ||
			!last.manual ||
			!work.managed ||
			!work.toolGroups.every((g) => g.complete) ||
			!isDeepStrictEqual(owner.target, ref)
		)
			return item;
		const live = await tx.doc(LiveDoc, id);
		const failure = live.runFailure;
		const native = work.attempts.at(-1);
		if (
			!native ||
			native.attemptId !== last.attemptId ||
			native.taskId !== last.taskId ||
			!native.reserved ||
			live.run ||
			!failure ||
			String(failure.taskId) !== last.taskId ||
			!["model_error", "aborted"].includes(failure.reason) ||
			String(failure.first) !== work.first ||
			!isDeepStrictEqual(failure.inputs.map(String), work.runInputs) ||
			(await tx.doc(InboxDoc, id)).items.length ||
			work.attempts.slice(0, -1).some((a) => unresolvedForDispatch(work, a))
		)
			return item;
		const phase = await tx.submission(Number(work.inputs[0]!.submissionId) as SubmissionId);
		if (
			!phase ||
			phase.conversationId !== id ||
			phase.type !== "input" ||
			phase.status !== "unanswered" ||
			String(phase.entry) !== work.first
		)
			return item;
		const leaf = String(await tx.latestEntryId(id));
		const terminal = await storedStep(tx, id, last);
		if (
			!terminal ||
			terminal.entryId !== leaf ||
			!["error", "aborted"].includes(terminal.message.stopReason) ||
			hasPrimaryOutput(terminal.message)
		)
			return item;
		if (!route || route.#disposed || route.#failedReason || route.#run) return item;
		const state = await tx.doc(RuntimeDoc);
		if (
			!isDeepStrictEqual(storedJson(state.resources[ref.key]), ref) ||
			exceedsSessionLimit(state.budget.primaryAttempts, state.limits.maxPrimaryAttempts)
		) {
			item.state = "exhausted";
			item.reason = "unavailable";
			return item;
		}
		try {
			const source = route.#primaryRoute();
			source.check();
			if (retryRouteKey(source, ref) !== chain.route || Object.hasOwn(primaryHolds(work), source.route))
				return item;
			if (!this.#managed?.retryAuthority) return item;
			this.#managed.retryAuthority(owner.principal, ref);
		} catch {
			return item;
		}
		const allowed = principal === owner.principal;
		if (allowed) {
			if (!last.notBefore || Date.now() >= last.notBefore) item.actions.push("now");
			else item.manualAt = last.notBefore;
		}
		if (chain.due !== null && !chain.stopped) {
			item.state = "waiting";
			item.dueAt = chain.due;
			if (allowed) item.actions.push("stop");
		} else if (limit && automatic >= limit && last.automatic && !chain.stopped) item.state = "exhausted";
		return item;
	}
	async #retryDecision(
		principal: string,
		change: RetryCommand,
		lookup: boolean,
		check: () => void,
		automatic: boolean,
	): Promise<"accepted" | "rejected" | "unknown"> {
		const target =
			change.kind === "action"
				? change.target
				: change.scope.kind === "personal"
					? null
					: change.scope.target;
		const guard = target && !lookup ? this.#workGuard(target, check) : check;
		checkAuthority(guard);
		if (
			!validKey(change.requestId) ||
			!validKey(principal) ||
			!validKey(change.revision) ||
			(change.kind === "policy" && !validPolicy(change.policy))
		)
			throw new MutationDenied("Invalid retry command");
		const key = hash([principal, change.requestId]);
		const fingerprint = hash([
			change.kind,
			target && [target.sessionId, target.key, target.conversationId, target.incarnation, target.profile],
			change.revision,
			change.kind === "policy"
				? [
						change.policy.mode,
						change.policy.fixedSeconds,
						change.policy.fixedAttempts,
						change.policy.exponentialAttempts,
					]
				: [change.action, change.workId, change.generationId],
		]);
		if (lookup)
			return this.#retryRead(guard, async (tx) => {
				const saved = await tx.doc(RetryDecisionDoc, key, null);
				return saved.fingerprint !== fingerprint ? "unknown" : saved.accepted ? "accepted" : "rejected";
			});
		let claimed: { route: DurableAdapter; id: string } | undefined;
		try {
			const outcome = await this.#persist(async (tx): Promise<"accepted" | "rejected" | "unknown"> => {
				checkAuthority(guard);
				const saved = automatic ? null : await tx.doc(RetryDecisionDoc, key, null);
				if (saved?.fingerprint)
					return saved.fingerprint !== fingerprint ? "rejected" : saved.accepted ? "accepted" : "rejected";
				const finish = (accepted: boolean) => {
					checkAuthority(guard);
					if (saved) {
						saved.fingerprint = fingerprint;
						saved.accepted = accepted;
					}
					return accepted ? ("accepted" as const) : ("rejected" as const);
				};
				if (change.kind === "policy") {
					const policy = await tx.doc(RetryPolicyDoc, retrySettingsKey(principal, target), null);
					if (policy.revision !== change.revision) return finish(false);
					policy.policy = storedJson(change.policy);
					policy.revision = randomUUID();
					policy.personal = !target;
					return finish(true);
				}
				const ref = change.target,
					id = conversationId(ref.conversationId),
					route = this.#routes.get(id);
				if (
					!route ||
					(await tx.doc(PrimaryIndexDoc, primaryKey(id, "latest"), null)).workId !== change.workId
				)
					return finish(false);
				const record = (await tx.doc(PrimaryWorkDoc, change.workId, null)).value;
				if (!record?.retry || record.retry.principal !== principal) return finish(false);
				const work = storedJson<WorkRecord>(record);
				const chain = work.retry!.chains.at(-1);
				if (!chain || chain.generationId !== change.generationId || chain.pending || !chain.steps.length)
					return finish(false);
				const facts = await this.#retryFacts(tx, ref, work, chain, principal, true);
				const actual = record.retry.chains.at(-1)!;
				if (automatic) {
					if (chain.stopped || chain.due === null || chain.due > Date.now()) return finish(false);
					if (!facts.actions.includes("now")) {
						if ((await tx.doc(LiveDoc, id)).run) return "unknown";
						actual.stopped = true;
						actual.due = null;
						return finish(false);
					}
				} else if (change.revision !== facts.revision || !facts.actions.includes(change.action))
					return finish(false);
				actual.due = null;
				if (!automatic) actual.stopped = true;
				if (change.action === "stop") return finish(true);
				const source = route.#primaryRoute();
				const authorize = () => {
					guard();
					source.check();
					const authority = this.#managedReady().retryAuthority;
					if (!authority) throw new MutationDenied("Inactive retry authority");
					authority(principal, ref);
				};
				checkAuthority(authorize);
				const continuationId = randomUUID();
				actual.pending = { id: continuationId, trigger: automatic ? "automatic" : "manual" };
				const sub = await route.#conversation.admit(tx, {
					type: "continue",
					requestId: "pakka.primary." + continuationId,
				});
				const index = await tx.doc(PrimaryIndexDoc, primaryKey(id, "continuation", continuationId), null);
				index.workId = work.workId;
				record.continuations.push({
					continuationId,
					submissionId: String(sub),
					principal,
					revision: facts.revision,
					cut: false,
					target: null,
				});
				checkAuthority(authorize);
				claimed = { route, id: continuationId };
				route.#continuationGuards.set(continuationId, authorize);
				return finish(true);
			});
			if (claimed) this.#harness.resume();
			checkAuthority(guard);
			return outcome;
		} catch (error) {
			if (claimed) claimed.route.#continuationGuards.delete(claimed.id);
			throw error;
		}
	}
	#managedPort(): ManagedAdapterPort {
		return Object.freeze({
			generationRetry: this.#retryPort(),
			primaryWork: this.#primaryWork.bind(this),
			continuePrimary: this.#continuePrimary.bind(this),
			budgetPolicy: (check: () => void) => this.#budgetPolicy(check),
			changeBudget: (input: RuntimeBudgetChange, check: () => void) => this.#changeBudget(input, check),
			budgetReceipt: (identity: Pick<RuntimeBudgetChange, "actorId" | "requestId">, check: () => void) =>
				this.#budgetReceipt(identity, check),
			budgetHistory: (query: RuntimeBudgetQuery, check: () => void) => this.#budgetHistory(query, check),
			view: () => {
				const managed = this.#managed!;
				return copy({
					sessionId: this.#sessionId,
					sessionFile: this.#sessionFile,
					phase: managed.closed
						? ("closed" as const)
						: managed.failure
							? ("failed" as const)
							: ("ready" as const),
					conversations: Object.values(managed.state.resources),
					limits: managed.state.limits,
					budget: managed.state.budget,
					...(managed.failure ? { lastError: managed.failure } : {}),
				});
			},
			profileChoices: () =>
				copy(
					[...this.#managedReady().profiles].map(([id, profile]) => ({
						id,
						model: profile.model,
						cwd: resolve(profile.cwd),
					})),
				),
			modelCatalogReadiness: () => {
				this.#managedReady();
				return this.#modelCatalogReadiness();
			},
			prepareModels: async () => {
				this.#managedReady();
				const readiness = await this.#prepareModels();
				this.#managedReady();
				return readiness;
			},
			modelAllowed: (selection: string) => {
				this.#managedReady();
				return this.#approvedModel(selection);
			},
			modelChoices: async () => {
				this.#managedReady();
				await this.#prepareModels();
				this.#managedReady();
				const source = primaryModels(this.#options, this.#rawModels);
				const available = new Set((await source.getAvailable()).map(modelKey));
				this.#managedReady();
				const catalog = this.#options.models
					? source.getModels()
					: source.getModels(modelReference(this.#options)?.provider);
				return copy(
					catalog.map((model) =>
						modelDTO(
							model,
							this.#options.models ? modelKey(model) : model.id,
							available.has(modelKey(model)),
						),
					),
				);
			},
			profileOptions: (id: string) => {
				const profile = this.#managedReady().profiles.get(id);
				if (!profile) throw new Error("Unapproved runtime profile");
				return profile;
			},
			optionsFor: (ref: ConversationRef) => this.#conversationOptions(ref),
			configuration: async (ref: ConversationRef) => {
				const options = await this.#conversationOptions(ref);
				return copy({
					model: options.model,
					cwd: options.cwd,
					...(options.models ? { thinkingLevel: options.thinkingLevel } : {}),
				});
			},
			composedProfile: async (ref: ConversationRef, check: () => void) => {
				checkAuthority(check);
				const options = await this.#conversationOptions(ref);
				const id = conversationId(ref.conversationId);
				const conversation = await this.#harness.conversation(id, BACKGROUND_CONTEXT);
				if (!conversation) throw new MutationDenied("Conversation is unavailable");
				const agent = await conversation.agent(BACKGROUND_CONTEXT);
				const saved =
					(await this.#harness.snapshot(ComposedProfileDoc, id, BACKGROUND_CONTEXT))?.saved ?? null;
				const managed = this.#managedReady();
				const skills = [
					...new Set(
						(
							await Promise.all(
								managed.contextSources
									.filter((source) => source.profiles.includes(ref.profile) && source.skillIds)
									.map((source) => source.skillIds!(options.cwd)),
							)
						).flat(),
					),
				]
					.sort()
					.slice(0, 64);
				const plugins = managed.agentFacets
					.filter((facet) => facet.profiles.includes(ref.profile))
					.map((facet) => ({ id: facet.id, available: facet.status().phase === "ready" }));
				this.#validateReference(ref);
				checkAuthority(check);
				return copy({
					saved,
					skills,
					plugins,
					effective: {
						model: options.model,
						cwd: options.cwd,
						thinkingLevel: options.thinkingLevel ?? null,
						instructions: agent.instructions ?? "",
						plugins: plugins
							.filter(({ id, available }) => available && (saved?.values.plugins?.includes(id) ?? true))
							.map(({ id }) => id),
						skills: skills.filter((id) => saved?.values.skills?.includes(id) ?? true),
					},
				});
			},
			directoryRoots: (ids?: readonly string[]) => {
				const managed = this.#managedReady();
				return copy(
					managed.explicitCwdRoots
						? managed.cwdRoots
						: [
								...new Set(
									[...managed.profiles]
										.filter(([id]) => !ids || ids.includes(id))
										.map(([, profile]) => approvedDirectory(profile.cwd, undefined, realpathSync)),
								),
							],
				);
			},
			validateReference: (ref: ConversationRef) => this.#validateReference(ref),
			directorySelectionRoots: (ids?: readonly string[]) => {
				const managed = this.#managedReady();
				return copy(
					managed.explicitCwdRoots
						? managed.selectionRoots
						: [
								...new Set(
									[...managed.profileSelectionRoots]
										.filter(([id]) => !ids || ids.includes(id))
										.map(([, root]) => root),
								),
							],
				);
			},
			catalog: (options: CatalogOptions) => this.#catalog(options),
			store: (options: RuntimeStoreOptions) => this.#store(options),
			records: (options: RuntimeRecordsOptions) => this.#records(options),
			artifactHistory: (ref: ConversationRef, strategyId: string, check: () => void) =>
				this.#artifactHistory(ref, strategyId, check),
			historicalWork: (options: HistoricalWorkOptions) => this.#historicalWork(options),
			readHistoricalEntry: (ref: ConversationRef, input: HistoricalEntryInput, check: () => void) =>
				this.#readHistoricalEntry(ref, input, check),
			jobs: (options: RuntimeJobOptions) => this.#jobs(options),
			readConversation: (ref: ConversationRef, check: () => void, options?: ConversationReadOptions) =>
				this.#readConversation(ref, check, options),
			refreshContextSources: async (ref: ConversationRef, options: ContextRefreshOptions) => {
				const target = copy(ref);
				this.#validateReference(target);
				const route = this.#routes.get(conversationId(target.conversationId));
				if (!route || route.#disposed) throw new MutationDenied("Conversation is not bound");
				return route.#refreshContextSources(target, options);
			},
			closeObservations: () => {
				this.#closingObservations = true;
				for (const route of this.#routes.values()) {
					route.#closingObservations = true;
					route.#feed.close();
					route.#assistantText.reset();
					route.#contextSlots.clear();
				}
			},
			observeConversation: (raw: ConversationRef, options: ObservationOptions) => {
				const ref = copy(raw);
				const route = this.#routes.get(conversationId(ref.conversationId));
				if (!route) throw new MutationDenied("Observation unavailable");
				const check = options.check;
				const authorize = () =>
					runSyncContextCheck(() => {
						this.#validateReference(ref);
						if (this.#closingObservations || route.#disposed || route.#failedReason)
							throw new MutationDenied("Observation closed");
					}, check);
				return route.#feed.open(
					{ ...options, check: authorize },
					() => this.#previewVersion + route.#liveVersion,
				);
			},
			observationRevision: (ref: ConversationRef, check: () => void) => {
				checkAuthority(() => {
					this.#validateReference(ref);
					check();
				});
				const route = this.#routes.get(conversationId(ref.conversationId));
				return this.#previewVersion + (route ? route.#liveVersion : 0);
			},
			prepareHistory: async (rawRef: ConversationRef, check: () => void) => {
				const ref = copy(rawRef);
				const authorize = this.#workGuard(ref, check);
				authorize();
				const route = this.#routes.get(conversationId(ref.conversationId));
				if (!route || route.#disposed) throw new MutationDenied("Historical frame is not bound");
				await route.refreshCache(true);
				authorize();
				if (route.#disposed || route.#cacheStale || route.#failedReason || !route.#executionCacheLoaded)
					throw new MutationDenied("Historical frame unavailable");
			},
			prepareExecution: async (ref: ConversationRef, check: () => void) => {
				const authorize = () =>
					checkAuthority(() => {
						this.#validateReference(ref);
						check();
					});
				authorize();
				const route = this.#routes.get(conversationId(ref.conversationId));
				if (!route || route.#disposed) throw new MutationDenied("Conversation execution frame is not bound");
				await route.#prepareModels();
				await route.refreshCache(true);
				authorize();
			},
			readAssistantText: (raw: ConversationRef, check: () => void, request: AssistantTextRequest) => {
				const ref = copy(raw),
					input = copy(request);
				const route = this.#routes.get(conversationId(ref.conversationId));
				if (!route) throw new MutationDenied("Observation unavailable");
				const authorize = () =>
					runSyncContextCheck(() => {
						this.#validateReference(ref);
						if (this.#closingObservations || route.#disposed || route.#failedReason)
							throw new MutationDenied("Observation closed");
					}, check);
				authorize();
				const page = route.#assistantText.read(input);
				authorize();
				return copy(page);
			},
			readTranscript: async (
				raw: ConversationRef,
				check: () => void,
				request: TranscriptRequest,
				signal?: AbortSignal,
			) => {
				const ref = copy(raw);
				const authorize = () => {
					signal?.throwIfAborted();
					checkAuthority(() => {
						this.#validateReference(ref);
						check();
					});
				};
				authorize();
				const archive = this.#storage?.entryArchive;
				if (!archive) throw new MutationDenied("Bounded archive observation is unavailable");
				const page = await readTranscriptPage(
					transcriptSource(
						archive,
						conversationId(ref.conversationId),
						executionContext(signal),
						[ref.sessionId, ref.conversationId, ref.incarnation],
						authorize,
						(header) => this.#indexedEntry(ref, header, authorize),
					),
					copy(request),
				);
				authorize();
				return copy(page);
			},
			previewConversation: (ref: ConversationRef, check: () => void, options?: ConversationPreviewOptions) =>
				this.#previewConversation(ref, check, options),
			readContent: (
				ref: ConversationRef,
				reference: ConversationContentReference,
				range: ConversationContentRange,
				check: () => void,
			) => this.#readContent(ref, reference, range, check),
			writeDisplay: (ref: ConversationRef, input: DisplayWrite, check: () => void) =>
				this.#writeDisplay(ref, input, check),
			createConversation: async (spec: ConversationSpec): Promise<ConversationRef> => {
				const managed = this.#managedReady();
				const profileId = spec.profile ?? "default",
					profile = managed.profiles.get(profileId);
				if (!profile) throw new Error("Unapproved runtime profile");
				if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(spec.key)) throw new Error("Invalid Conversation key");
				await this.#persist(async (tx) => {
					const state = await tx.doc(RuntimeDoc);
					if (Object.hasOwn(state.resources, spec.key)) {
						if (state.resources[spec.key]!.profile !== profileId)
							throw new MutationDenied("Conversation profile conflict");
						return;
					}
					if (exceedsSessionLimit(state.conversationCount, state.limits.maxConversations))
						throw new MutationDenied("Session Conversation limit exhausted");
					const created = await tx.createConversation({ ownership: { kind: "ownerless" } });
					const extension = this.#registry!.snapshot().extension(
						profileId === "default" ? "pakka-core-extension" : "pakka-profile-" + profileId,
					)!;
					await configure(tx, created.id, {
						model: modelReference(profile, profile.model),
						extensions: [extension],
						instructions: profile.systemPrompt,
						thinkingLevel: profile.thinkingLevel,
						cwd: profile.cwd,
					});
					state.conversationCount++;
					state.resources[spec.key] = {
						key: spec.key,
						sessionId: this.#sessionId,
						conversationId: String(created.id),
						incarnation: randomUUID(),
						profile: profileId,
					};
				});
				return copy(this.#managed!.state.resources[spec.key]!);
			},
			attach: async (ref: ConversationRef, notify: (notice: Notice) => void, control: AdapterControl) => {
				this.#validateReference(ref);
				const id = conversationId(ref.conversationId);
				if (this.#routes.has(id)) throw new Error("Conversation already bound");
				const conversation = await this.#harness.conversation(id, BACKGROUND_CONTEXT);
				if (!conversation) throw new Error("Managed Conversation is missing");
				const profile = await this.#conversationOptions(ref);
				const adapter = new DurableAdapter(
					this.#harness,
					conversation,
					this.#sessionId,
					this.#sessionFile,
					notify,
					control,
					profile,
					this.#rawModels,
				);
				adapter.#routes = this.#routes;
				adapter.#registry = this.#registry;
				adapter.#managed = this.#managed;
				adapter.#inferenceModels = this.#inferenceModels;
				adapter.#storage = this.#storage;
				adapter.#lazyObservation = this.#lazyObservation;
				this.#routes.set(id, adapter);
				await adapter.#initStream();
				await adapter.refreshCache();
				return adapter;
			},
			admitFacet: async (
				ref: ConversationRef,
				opts: { readonly facetId: string; readonly admitted: boolean },
				check: () => void,
			): Promise<ConversationRef> => {
				checkAuthority(check);
				this.#managedReady();
				this.#validateReference(ref);
				const managed = this.#managed!;
				const facet = managed.agentFacets.find(
					(f) => f.id === opts.facetId && f.profiles.includes(ref.profile),
				);
				if (!facet) throw new ConfigurationChangeRefusedError("Unapproved AgentFacet for profile");
				if (opts.admitted && facet.status().phase !== "ready")
					throw new ConfigurationChangeRefusedError("AgentFacet is not published by host");
				const to = conversationId(ref.conversationId);
				const registry = this.#registry!.snapshot();
				const profile = managed.profiles.get(ref.profile)!;
				await this.#persist(async (tx) => {
					checkAuthority(check);
					const admission = await tx.doc(ConversationAdmissionDoc, to);
					admission.epoch += 1;
					admission.admittedFacets = [
						...updateAdmittedFacets(admission.admittedFacets, opts.facetId, opts.admitted),
					];
					const agent = await tx.doc(AgentDoc, to);
					const extensionNames = new Set<string>([profileExtensionName(ref.profile)]);
					if (profile.codemode?.enabled === true) extensionNames.add("codemode");
					for (const admittedId of admission.admittedFacets) {
						extensionNames.add(profileFacetName(admittedId));
					}
					agent.extensions = [...extensionNames].filter((n) => Boolean(registry.extension(n)));
					if (!opts.admitted) {
						const removedTools = agentFacetSource(facet).definition.tools.map((t) => t.name);
						agent.modelTools = mergeModelToolsAdd(agent.modelTools, [], removedTools);
					}
				});
				// Incarnation remains stable across session-level opt-in facet admission!
				return Object.freeze({ ...ref });
			},
			waitForIdle: async () => {
				this.#managedReady();
				// This is an explicit progress-enabling command, unlike cold metadata/history reads.
				await Promise.all([...this.#routes.values()].map((adapter) => adapter.refreshCache(true)));
				await this.#harness.waitForIdle(BACKGROUND_CONTEXT);
				await Promise.all([...this.#routes.values()].map((adapter) => adapter.idle()));
			},
			close: async () => {
				if (this.#managed!.closed) return;
				this.#managed!.closed = true;
				for (const timer of this.#retryTimers.values()) clearTimeout(timer);
				this.#retryTimers.clear();
				for (const route of this.#routes.values()) route.#contextSlots.clear();
				for (const unsubscribe of this.#facetSubscriptions.splice(0)) unsubscribe();
				await this.#harness.close(BACKGROUND_CONTEXT);
				if (this.#codemodeSandbox) {
					await this.#codemodeSandbox.close();
					this.#codemodeSandbox = undefined;
				}
				await Promise.all([...this.#routes.values()].map((route) => route.#closeExecution()));
				await this.#database?.close();
				this.#managed!.unsubscribe?.();
				await this.#releaseWriter?.();
			},
		});
	}
	async #executeToolSearch(
		convId: ConversationId,
		query: string,
		limit: number,
	): Promise<{ output: { type: "text"; text: string }[]; isError?: boolean }> {
		const managed = this.#managed;
		const profileId =
			(managed &&
				Object.values(managed.state.resources).find((r) => r.conversationId === String(convId))?.profile) ??
			"default";
		const profileOpts = managed?.profiles.get(profileId) ?? this.#options;
		const snapshotAdmission = await this.#harness.snapshot(
			ConversationAdmissionDoc,
			convId,
			BACKGROUND_CONTEXT,
		);
		const capturedEpoch = snapshotAdmission?.epoch ?? 0;
		const admittedSet = new Set(snapshotAdmission?.admittedFacets ?? []);
		const candidates: DeferredToolCandidate[] = [];
		for (const tool of profileOpts.tools ?? []) {
			if (tool.deferred === true) {
				candidates.push({
					name: tool.name,
					description: tool.description,
					facetId: null,
					isOptInFacet: false,
					capturedHostGeneration: null,
				});
			}
		}
		for (const facet of managed?.agentFacets ?? []) {
			if (!facet.profiles.includes(profileId)) continue;
			const status = facet.status();
			if (status.phase !== "ready") continue;
			const def = agentFacetSource(facet).definition;
			const isOptIn = (def.defaultAdmission ?? "enabled") === "opt-in";
			if (isOptIn && !admittedSet.has(def.id)) continue;
			for (const tool of def.tools) {
				if (tool.deferred === true) {
					candidates.push({
						name: tool.name,
						description: tool.description,
						facetId: def.id,
						isOptInFacet: isOptIn,
						capturedHostGeneration: status.generation,
					});
				}
			}
		}
		const matched = searchDeferredToolCandidates(candidates, query, limit);
		if (!matched.length) {
			return { output: [{ type: "text", text: "No matching deferred tools found." }] };
		}
		// Atomic end-of-search commit with dual-layer CAS (session epoch + host facet generation).
		const casResult = await this.#persist(async (tx) => {
			const liveAdmission = await tx.doc(ConversationAdmissionDoc, convId);
			const checked = validateDeferredToolAdmissionCas({
				capturedEpoch,
				currentEpoch: liveAdmission.epoch,
				currentAdmittedFacets: new Set(liveAdmission.admittedFacets),
				candidates: matched,
				liveHostFacetStatus: (facetId) => managed?.agentFacets.find((f) => f.id === facetId)?.status(),
			});
			if (!checked.ok) return checked;
			const agent = await tx.doc(AgentDoc, convId);
			agent.modelTools = mergeModelToolsAdd(agent.modelTools, checked.verifiedNames);
			return checked;
		});
		if (!casResult.ok) {
			return {
				isError: true,
				output: [{ type: "text", text: casResult.reason }],
			};
		}
		return {
			output: [
				{
					type: "text",
					text: `Loaded deferred tools: ${casResult.verifiedNames.join(", ")}`,
				},
			],
		};
	}

	async #readConversation(
		rawRef: ConversationRef,
		check: () => void,
		rawOptions: ConversationReadOptions = {},
	): Promise<ConversationSnapshot> {
		const ref = copy(rawRef),
			options = copy(rawOptions);
		if (
			!options ||
			typeof options !== "object" ||
			Array.isArray(options) ||
			Object.keys(options).some((key) => !["limit", "beforeEntryId"].includes(key)) ||
			(options.limit !== undefined &&
				(!Number.isSafeInteger(options.limit) || options.limit < 1 || options.limit > 256)) ||
			(options.beforeEntryId !== undefined &&
				(typeof options.beforeEntryId !== "string" ||
					!options.beforeEntryId.length ||
					options.beforeEntryId.length > 256 ||
					/[\x00-\x1f\x7f]/.test(options.beforeEntryId)))
		)
			throw new MutationDenied("Invalid bounded Conversation page options");
		const authorize = () =>
			checkAuthority(() => {
				this.#validateReference(ref);
				check();
			});
		authorize();
		const page = await this.#previewConversation(ref, check, options, true);
		authorize();
		return page;
	}
	async #smallTranscriptEntry(ref: ConversationRef, header: EntryHeader, authorize: () => void) {
		const row = await this.#storage!.entry(conversationId(ref.conversationId), header.id, BACKGROUND_CONTEXT);
		authorize();
		if (!row || row.commitSeq !== header.commitSeq) throw new MutationDenied("Entry revision changed");
		const { entry } = row;
		return {
			id: String(entry.id),
			conversationId: ref.conversationId,
			...(String(entry.conversationId) === ref.conversationId
				? {}
				: { sourceConversationId: String(entry.conversationId) }),
			kind: entry.kind,
			...(entry.byTaskId === undefined ? {} : { taskId: String(entry.byTaskId) }),
			messages: (entry.model ?? []).flatMap((item) => {
				const value = transcriptMessage(item);
				return value ? [value] : [];
			}),
			...(entry.kind === DisplayEntry.kind ? { display: storedJson<DisplayWrite>(entry.data) } : {}),
		};
	}
	async #indexedEntry(
		ref: ConversationRef,
		header: EntryHeader,
		authorize: () => void,
	): Promise<IndexedConversationEntry> {
		const key = JSON.stringify([ref.conversationId, String(header.id), String(header.commitSeq)]);
		const cached = this.#previewEntries.get(key);
		if (cached) {
			this.#previewEntries.delete(key);
			this.#previewEntries.set(key, cached);
			authorize();
			return cached.value;
		}
		const archive = this.#storage?.entryArchive;
		if (!archive) throw new MutationDenied("Bounded archive observation is unavailable");
		const index = await indexEntryJson(async (offset, length) => {
			authorize();
			const chunk = await archive.read(
				conversationId(ref.conversationId),
				header.id,
				{ offset, length, commitSeq: header.commitSeq },
				BACKGROUND_CONTEXT,
			);
			authorize();
			if (!chunk || chunk.commitSeq !== header.commitSeq || chunk.byteLength !== header.byteLength)
				throw new MutationDenied("Original entry revision changed or disappeared");
			return chunk.bytes;
		}, header.byteLength);
		const value = projectConversationEntry(index, header, ref);
		const bytes = Buffer.byteLength(
			JSON.stringify({ entry: value.entry, contents: [...value.contents.values()] }),
			"utf8",
		);
		if (bytes <= 2 * 1024 * 1024) {
			for (; this.#previewEntriesBytes + bytes > 2 * 1024 * 1024 && this.#previewEntries.size; ) {
				const oldest = this.#previewEntries.entries().next().value;
				if (!oldest) break;
				this.#previewEntries.delete(oldest[0]);
				this.#previewEntriesBytes -= oldest[1].bytes;
			}
			const previous = this.#previewEntries.get(key);
			if (previous) this.#previewEntriesBytes -= previous.bytes;
			this.#previewEntries.set(key, { value, bytes });
			this.#previewEntriesBytes += bytes;
		}
		authorize();
		return value;
	}
	async #previewConversation(
		rawRef: ConversationRef,
		check: () => void,
		rawOptions: ConversationPreviewOptions = {},
		transcript = false,
	): Promise<ConversationSnapshot> {
		const ref = copy(rawRef),
			options = copy(rawOptions);
		if (
			!options ||
			typeof options !== "object" ||
			Array.isArray(options) ||
			Object.keys(options).some((key) => !["limit", "beforeEntryId", "maxBytes"].includes(key)) ||
			(options.limit !== undefined &&
				(!Number.isSafeInteger(options.limit) || options.limit < 1 || options.limit > 256)) ||
			(options.maxBytes !== undefined &&
				(!Number.isSafeInteger(options.maxBytes) ||
					options.maxBytes < 16384 ||
					options.maxBytes > 256 * 1024)) ||
			(options.beforeEntryId !== undefined &&
				(!/^[1-9]\d*$/.test(options.beforeEntryId) || !Number.isSafeInteger(Number(options.beforeEntryId))))
		)
			throw new MutationDenied("Invalid bounded Conversation preview page options");
		const authorize = () =>
			checkAuthority(() => {
				this.#validateReference(ref);
				check();
			});
		authorize();
		const route = this.#routes.get(conversationId(ref.conversationId));
		if (!route || route.#disposed) throw new MutationDenied("Conversation observation is not bound");
		const version = this.#previewVersion + route.#liveVersion;
		const key = JSON.stringify([ref, options, version, transcript]);
		const cached = this.#previewPages.get(key);
		if (cached) {
			this.#previewPages.delete(key);
			this.#previewPages.set(key, cached);
			authorize();
			return copy(cached.value);
		}
		const archive = this.#storage?.entryArchive;
		if (!archive) throw new MutationDenied("Bounded archive observation is unavailable");
		const id = conversationId(ref.conversationId);
		if (options.beforeEntryId !== undefined) {
			const boundary = await archive.header(id, Number(options.beforeEntryId) as EntryId, BACKGROUND_CONTEXT);
			authorize();
			if (!boundary) throw new MutationDenied("Unknown Conversation preview boundary");
		}
		const limit = options.limit ?? (transcript ? 256 : 64);
		const maxBytes = transcript ? 2 * 1024 * 1024 : (options.maxBytes ?? 256 * 1024);
		const slot = !transcript && options.beforeEntryId === undefined ? this.#savedPreview : undefined;
		const savedKey = JSON.stringify([ref, limit]);
		const epoch = slot?.epoch;
		const presentation = async () => {
			const [live, usage] = await Promise.all([
				this.#harness.snapshot(LiveDoc, id, BACKGROUND_CONTEXT),
				this.#harness.snapshot(UsageDoc, id, BACKGROUND_CONTEXT),
			]);
			authorize();
			const state = previewState(live, usage);
			return { ref, usage: state.usage, live: fitLivePreview(state.live, Math.floor(maxBytes / 2)) };
		};
		let envelope = await presentation();
		let rows = slot && slot.epoch === epoch ? slot.get(savedKey, rowBudget(envelope, maxBytes)) : undefined;
		if (!rows) {
			const headers = await archive.scan(
				{
					conversationId: id,
					order: "descending",
					...(options.beforeEntryId ? { maxEntryId: (Number(options.beforeEntryId) - 1) as EntryId } : {}),
				},
				limit,
				undefined,
				BACKGROUND_CONTEXT,
			);
			authorize();
			// A newly stored answer may have overtaken the first live read.
			// Re-sample after the scan rather than displaying both copies.
			if (version !== this.#previewVersion + route.#liveVersion) envelope = await presentation();
			let cost: { min: number; next: number } | undefined;
			rows = await previewRows(
				headers,
				ref.conversationId,
				envelope,
				maxBytes,
				authorize,
				async (header) => {
					if (transcript && header.byteLength <= 32768)
						return this.#smallTranscriptEntry(ref, header, authorize);
					const item = await this.#indexedEntry(ref, header, authorize);
					return item.entry;
				},
				(min, next) => {
					cost = { min, next };
				},
			);
			if (slot && epoch !== undefined && cost) slot.remember(epoch, savedKey, rows, cost.min, cost.next);
		}
		const page: ConversationSnapshot = { ...envelope, ...rows };
		const measured = Buffer.byteLength(JSON.stringify(page), "utf8");
		if (version === this.#previewVersion + route.#liveVersion && measured <= 2 * 1024 * 1024) {
			for (; this.#previewPagesBytes + measured > 2 * 1024 * 1024 && this.#previewPages.size; ) {
				const oldest = this.#previewPages.entries().next().value;
				if (!oldest) break;
				this.#previewPages.delete(oldest[0]);
				this.#previewPagesBytes -= oldest[1].bytes;
			}
			const previous = this.#previewPages.get(key);
			if (previous) this.#previewPagesBytes -= previous.bytes;
			this.#previewPages.set(key, { value: page, bytes: measured });
			this.#previewPagesBytes += measured;
		}
		authorize();
		return copy(page);
	}
	async #readContent(
		rawRef: ConversationRef,
		rawReference: ConversationContentReference,
		rawRange: ConversationContentRange,
		check: () => void,
	): Promise<ConversationContentChunk> {
		const ref = copy(rawRef),
			reference = copy(rawReference),
			range = copy(rawRange);
		const authorize = () =>
			checkAuthority(() => {
				this.#validateReference(ref);
				check();
			});
		authorize();
		if (
			!reference ||
			reference.source !== "entry" ||
			typeof reference.entryId !== "string" ||
			!/^[1-9]\d*$/.test(reference.entryId) ||
			!Number.isSafeInteger(Number(reference.entryId)) ||
			!range ||
			Object.keys(range).some((key) => !["offset", "length"].includes(key)) ||
			!Number.isSafeInteger(range.offset) ||
			range.offset < 0 ||
			!Number.isSafeInteger(range.length) ||
			range.length < 8 ||
			range.length > 65536
		)
			throw new MutationDenied("Invalid original content reference/range");
		const archive = this.#storage?.entryArchive;
		if (!archive) throw new MutationDenied("Bounded archive observation is unavailable");
		const id = conversationId(ref.conversationId),
			entry = Number(reference.entryId) as EntryId;
		const header = await archive.header(id, entry, BACKGROUND_CONTEXT);
		authorize();
		if (
			!header ||
			String(header.commitSeq) !== reference.revision ||
			(reference.sourceConversationId !== undefined &&
				String(header.conversationId) !== reference.sourceConversationId)
		)
			throw new MutationDenied("Original content source revision/visibility changed");
		const indexed = await this.#indexedEntry(ref, header, authorize);
		const result = await readPreviewContent(indexed, reference, range, async (offset, length) => {
			authorize();
			const chunk = await archive.read(
				id,
				entry,
				{ offset, length, commitSeq: header.commitSeq },
				BACKGROUND_CONTEXT,
			);
			authorize();
			if (!chunk || chunk.commitSeq !== header.commitSeq || chunk.byteLength !== header.byteLength)
				throw new MutationDenied("Original content source changed");
			return chunk.bytes;
		});
		authorize();
		return copy(result);
	}
	async #writeDisplay(
		rawRef: ConversationRef,
		rawInput: DisplayWrite,
		check: () => void,
	): Promise<DisplayReceipt> {
		const ref = copy(rawRef),
			input = copy(rawInput);
		const authorize = () =>
			checkAuthority(() => {
				this.#validateReference(ref);
				check();
			});
		authorize();
		if (
			!input ||
			Object.keys(input).some(
				(key) => !["namespace", "actorId", "requestId", "kind", "text"].includes(key),
			) ||
			!validKey(input.namespace) ||
			!validKey(input.actorId) ||
			!validKey(input.requestId) ||
			!["card", "chat"].includes(input.kind) ||
			typeof input.text !== "string" ||
			Buffer.byteLength(input.text, "utf8") > 16384
		)
			throw new MutationDenied("Invalid bounded display record");
		const key = hash([input.actorId, input.requestId]),
			fingerprint = hash(input);
		const entryId = await this.#persist(async (tx) => {
			authorize();
			const state = await tx.doc(DisplayReceipts, conversationId(ref.conversationId), input.namespace, null);
			const existing = state.receipts[key];
			if (existing) {
				if (existing.fingerprint !== fingerprint) throw new MutationDenied("Display request conflict");
				return existing.entryId;
			}
			if (state.count >= 4096) throw new MutationDenied("Display namespace capacity exhausted");
			authorize();
			const entry = await tx.appendEntry(DisplayEntry, conversationId(ref.conversationId), {
				data: storedJson<JsonRepresentation<DisplayWrite>>(input),
			});
			state.receipts[key] = { fingerprint, entryId: String(entry.id) };
			state.count++;
			return String(entry.id);
		});
		return copy({
			ref,
			namespace: input.namespace,
			actorId: input.actorId,
			requestId: input.requestId,
			entryId,
		});
	}
	async #readHistoricalEntry(
		rawRef: ConversationRef,
		rawInput: HistoricalEntryInput,
		check: () => void,
	): Promise<HistoricalEntryContent> {
		const ref = copy(rawRef),
			input = copy(rawInput),
			offset = input.offset ?? 0,
			limit = input.limit ?? 4096;
		const authorize = () =>
			checkAuthority(() => {
				this.#validateReference(ref);
				check();
			});
		authorize();
		if (
			!/^[1-9][0-9]*$/u.test(input.entryId) ||
			!Number.isSafeInteger(Number(input.entryId)) ||
			!/^[a-f0-9]{64}$/u.test(input.contentVersion) ||
			!Number.isSafeInteger(offset) ||
			offset < 0 ||
			!Number.isSafeInteger(limit) ||
			limit < 1 ||
			limit > 16384
		)
			throw new MutationDenied("Invalid historical entry identity or range");
		const storage = this.#storage,
			archive = storage?.entryArchive;
		if (!storage || !archive) throw new MutationDenied("Historical entry archive unavailable");
		const id = Number(input.entryId) as EntryId,
			conversation = conversationId(ref.conversationId);
		const header = await archive.header(conversation, id, BACKGROUND_CONTEXT);
		authorize();
		if (!header || header.byteLength > 1024 * 1024)
			throw new MutationDenied("Historical entry version unavailable within the bounded read budget");
		const record = await storage.entry(conversation, id, BACKGROUND_CONTEXT);
		authorize();
		if (
			!record ||
			record.commitSeq !== header.commitSeq ||
			hash([record.entry, record.entry.model ?? []]) !== input.contentVersion
		)
			throw new MutationDenied("Historical entry content version unavailable");
		const points = Array.from(JSON.stringify(record.entry.model ?? []));
		if (offset > points.length) throw new MutationDenied("Historical entry offset beyond content");
		authorize();
		return copy({
			entryId: input.entryId,
			contentVersion: input.contentVersion,
			text: points.slice(offset, offset + limit).join(""),
			offset,
			nextOffset: offset + limit < points.length ? offset + limit : null,
		});
	}
	#historicalWork(options: HistoricalWorkOptions): HistoricalWork {
		const native = nativeCompresserSessions.get(options.session);
		if (!native || native.kind !== "historian")
			throw new MutationDenied("Explicit original Historian Session required");
		const { namespace, maxPending, maxAttempts } = copy({
			namespace: options.namespace,
			maxPending: options.maxPending,
			maxAttempts: options.maxAttempts,
		});
		const policy = (plan: HistoricalPlan) => {
			const selected = [
				...(this.#options.inference?.policies ?? []),
				...(this.#options.inference?.configured?.policies ?? []),
			].find((p) => p.strategyId === plan.strategyId);
			if (
				!selected ||
				(selected.modelKeys !== null && !selected.modelKeys.includes(plan.request.modelKey)) ||
				plan.maxCalls > selected.maxJobCalls ||
				!plan.request.outputTool
			)
				throw new MutationDenied("Historical model policy refused");
			if (
				plan.request.maxOutputTokens !== undefined &&
				(!Number.isSafeInteger(plan.request.maxOutputTokens) || plan.request.maxOutputTokens < 0)
			)
				throw new MutationDenied("Invalid historical output limit");
			return selected;
		};
		const source = (plan: HistoricalPlan): GovernedConversation["source"] => ({
			jobId: hash([namespace, plan.source, plan.id]),
			planId: plan.id,
			sessionId: plan.source.sessionId,
			conversationId: plan.source.conversationId,
		});
		return createHistoricalWork(
			this.#records({ namespace }),
			{
				identity: async () => {
					native.check();
					return native.sessionId;
				},
				validate: async (plan, check) => {
					policy(plan);
					const history = this.#artifactHistory(plan.source, plan.strategyId, check);
					for (const ref of plan.artifacts) await history.read(ref);
					check();
				},
				run: async (plan, callbacks, validateCall, signal) => {
					const approved = policy(plan),
						definition = this.#inferenceModel(plan.request.modelKey);
					if (!definition) throw new MutationDenied("Historical model unavailable");
					const controller = new AbortController(),
						abort = () => controller.abort(signal?.reason);
					if (signal?.aborted) abort();
					else signal?.addEventListener("abort", abort, { once: true });
					const timeout = setTimeout(
						() => controller.abort(new Error("Historian deadline reached")),
						approved.timeoutMs,
					);
					timeout.unref();
					try {
						return await native.run(
							{
								source: source(plan),
								request: plan.request,
								cap: Math.min(
									approved.maxOutputTokens,
									definition.model.maxTokens,
									plan.request.maxOutputTokens || Infinity,
								),
								timeoutMs: approved.timeoutMs,
								signal: controller.signal,
								validateCall,
								check: () => {
									this.#validateReference(plan.source);
									callbacks.check();
								},
								begin: callbacks.begin,
								complete: callbacks.complete,
								reserve: async () => true,
							},
							definition,
						);
					} finally {
						clearTimeout(timeout);
						signal?.removeEventListener("abort", abort);
					}
				},
				recover: (plan) => native.recover(source(plan), plan.request),
				active: (plan) => native.active(source(plan).jobId),
				retired: (plan, check) => native.retired(source(plan), plan.request, check),
			},
			{ maxPending, maxAttempts },
		);
	}
	#artifactHistory(rawRef: ConversationRef, strategyId: string, check: () => void): ArtifactHistory {
		const ref = copy(rawRef);
		if (typeof strategyId !== "string" || !strategyId || strategyId.length > 256)
			throw new MutationDenied("Invalid artifact strategy identity");
		const authorize = () =>
			checkAuthority(() => {
				this.#validateReference(ref);
				check();
			});
		authorize();
		this.#boundedRecords = true;
		const namespace = JSON.stringify([
			"pakka.conversation-journal.v2",
			ref.conversationId,
			strategyId,
			"records",
		]);
		const key = hash(JSON.stringify([ref.sessionId, namespace]));
		const load = async <T>(read: () => Promise<T>): Promise<T> => {
			try {
				return await read();
			} catch (error) {
				this.storageUnknown("Artifact history storage unavailable");
				throw error;
			}
		};
		return createArtifactHistoryReader({
			ref,
			strategyId,
			check: authorize,
			head: () =>
				load(async () => {
					const direct = await this.#harness.snapshot(JournalHeadDoc, key, BACKGROUND_CONTEXT);
					if (direct) return direct.version;
					// Legacy batches remain readable; all new commits write a keyed head atomically.
					const index = await this.#harness.snapshot(JournalIndexDoc, BACKGROUND_CONTEXT);
					return index?.heads[key]?.version ?? 0;
				}),
			batch: (version) =>
				load(async () => {
					const batch = await this.#harness.snapshot(
						JournalBatchDoc,
						key + "." + version,
						BACKGROUND_CONTEXT,
					);
					if (
						!batch ||
						batch.key !== key ||
						batch.version !== version ||
						!Array.isArray(batch.records) ||
						!batch.records.length
					)
						throw Error("Missing artifact batch");
					const { checksum, ...payload } = batch;
					if (hash(payload) !== checksum) throw Error("Artifact batch digest mismatch");
					return { records: storedJson<JsonValue[]>(batch.records), digest: checksum };
				}),
		});
	}
	#records(raw: RuntimeRecordsOptions): RuntimeRecords {
		this.#managedReady();
		this.#boundedRecords = true;
		if (!raw || !validKey(raw.namespace))
			throw new RecordsRequestRefusedError("invalid", "Invalid records namespace");
		const namespace = raw.namespace;
		const address = (kind: string, key: string) => hash([namespace, kind, key]);
		const name = (value: unknown): value is string =>
			typeof value === "string" && value.length > 0 && value.length <= 256 && !/[\u0000-\u001f]/u.test(value);
		const authority = (check: () => void) =>
			checkAuthority(() => {
				this.#managedReady();
				check();
			});
		const read = async <T>(check: () => void, load: () => Promise<T>): Promise<T> => {
			authority(check);
			let value: T;
			try {
				value = await load();
			} catch (error) {
				if (!(error instanceof MutationDenied)) this.storageUnknown("Records read unknown: " + String(error));
				throw error;
			}
			authority(check);
			return copy(value);
		};
		const object = (value: JsonObject) => {
			try {
				json(value);
			} catch {
				throw new RecordsRequestRefusedError("invalid", "Invalid record JSON");
			}
			if (
				!value ||
				typeof value !== "object" ||
				Array.isArray(value) ||
				Buffer.byteLength(JSON.stringify(value)) > 384 * 1024
			)
				throw new RecordsRequestRefusedError("capacity", "Record byte capacity exceeded");
		};
		return Object.freeze({
			revision: async (stream: string, check: () => void) => {
				if (!name(stream)) throw new RecordsRequestRefusedError("invalid", "Invalid stream identity");
				return read(
					check,
					async () =>
						(await this.#harness.snapshot(RecordStreamDoc, address("stream", stream), BACKGROUND_CONTEXT))
							?.count ?? 0,
				);
			},
			get: async (key: string, check: () => void) => {
				if (!name(key)) throw new RecordsRequestRefusedError("invalid", "Invalid record key");
				return read(check, async () => {
					const state = await this.#harness.snapshot(RecordCellDoc, address("key", key), BACKGROUND_CONTEXT);
					return { key, version: state?.version ?? 0, data: state?.data ?? null };
				});
			},
			receipt: async (requestId: string, check: () => void) => {
				if (!name(requestId))
					throw new RecordsRequestRefusedError("invalid", "Invalid records request identity");
				return read(
					check,
					async () =>
						(
							await this.#harness.snapshot(
								RecordReceiptDoc,
								address("receipt", requestId),
								BACKGROUND_CONTEXT,
							)
						)?.receipt ?? null,
				);
			},
			commit: async (rawInput: RuntimeRecordsCommit, check: () => void) => {
				const beforeCommit = () => {
					try {
						authority(check);
					} catch {
						throw new RecordsRequestRefusedError("denied", "Records authority refused before commit");
					}
				};
				beforeCommit();
				if (
					!rawInput ||
					!name(rawInput.requestId) ||
					!Array.isArray(rawInput.reads) ||
					!Array.isArray(rawInput.writes) ||
					!Array.isArray(rawInput.append) ||
					rawInput.reads.length > 128 ||
					rawInput.writes.length > 64 ||
					rawInput.append.length > 64
				)
					throw new RecordsRequestRefusedError("invalid", "Invalid bounded records transaction");
				for (const value of rawInput.reads)
					if (
						!value ||
						!name(value.key) ||
						!Number.isSafeInteger(value.version) ||
						value.version < 0 ||
						value.version >= Number.MAX_SAFE_INTEGER
					)
						throw new RecordsRequestRefusedError("invalid", "Invalid record version");
				if (
					rawInput.freezeLegacy &&
					(!Number.isSafeInteger(rawInput.freezeLegacy.expectedVersion) ||
						rawInput.freezeLegacy.expectedVersion < 0 ||
						!Number.isSafeInteger(rawInput.freezeLegacy.maxBytes) ||
						rawInput.freezeLegacy.maxBytes < 1 ||
						rawInput.freezeLegacy.maxBytes > 16 * 1024 * 1024)
				)
					throw new RecordsRequestRefusedError("invalid", "Invalid legacy migration boundary");
				const expectations = new Map(rawInput.reads.map((r) => [r.key, r.version]));
				if (
					expectations.size !== rawInput.reads.length ||
					new Set(rawInput.writes.map((w) => w.key)).size !== rawInput.writes.length
				)
					throw new RecordsRequestRefusedError("invalid", "Duplicate record key");
				for (const value of rawInput.writes) {
					if (!value || !name(value.key) || !expectations.has(value.key))
						throw new RecordsRequestRefusedError("invalid", "Every write requires a read version");
					object(value.data);
				}
				for (const value of rawInput.append) {
					if (!value || !name(value.stream))
						throw new RecordsRequestRefusedError("invalid", "Invalid stream identity");
					object(value.data);
				}
				if (rawInput.work !== undefined && (!Array.isArray(rawInput.work) || rawInput.work.length > 64))
					throw new RecordsRequestRefusedError("invalid", "Invalid active work set");
				for (const item of rawInput.work ?? [])
					if (
						!item ||
						!name(item.key) ||
						(item.state !== null && (!name(item.state) || item.state.length > 64)) ||
						!rawInput.writes.some((row) => row.key === item.key)
					)
						throw new RecordsRequestRefusedError("invalid", "Work requires an exact record write");
				if (new Set((rawInput.work ?? []).map((item) => item.key)).size !== (rawInput.work?.length ?? 0))
					throw new RecordsRequestRefusedError("invalid", "Duplicate work key");
				if (Buffer.byteLength(JSON.stringify(rawInput)) > 1024 * 1024)
					throw new RecordsRequestRefusedError("capacity", "Transaction byte capacity exceeded");
				const input = copy(rawInput),
					fingerprint = hash(input);
				const result = await this.#persist(async (tx) => {
					beforeCommit();
					const saved = await tx.doc(RecordReceiptDoc, address("receipt", input.requestId), null);
					if (saved.receipt) {
						if (saved.receipt.fingerprint !== fingerprint)
							throw new RecordsRequestRefusedError("conflict", "Records request identity conflict");
						beforeCommit();
						return storedJson<RuntimeRecordsReceipt>(saved.receipt);
					}
					if (input.freezeLegacy) {
						const fence = await tx.doc(RecordLegacyFenceDoc, namespace, null);
						const old = await tx.doc(CoordinatorDoc, namespace, {
							namespace,
							maxBytes: input.freezeLegacy.maxBytes,
						});
						if (
							old.version !== input.freezeLegacy.expectedVersion ||
							old.options.maxBytes !== input.freezeLegacy.maxBytes ||
							fence.frozen
						)
							throw new RecordsRequestRefusedError("conflict", "Legacy migration snapshot conflict");
						fence.frozen = true;
						fence.version = old.version;
					}
					for (const item of input.reads) {
						const state = await tx.doc(RecordCellDoc, address("key", item.key), null);
						if (state.version !== item.version)
							throw new RecordsRequestRefusedError("conflict", "Record version conflict: " + item.key);
					}
					for (const item of input.writes) {
						const state = await tx.doc(RecordCellDoc, address("key", item.key), null);
						state.data = storedJson<JsonRepresentation<JsonObject>>(item.data);
						state.version++;
					}
					for (const item of input.append) {
						const streamKey = address("stream", item.stream);
						const head = await tx.doc(RecordStreamDoc, streamKey, null);
						if (!Number.isSafeInteger(head.count) || head.count >= Number.MAX_SAFE_INTEGER)
							throw new RecordsRequestRefusedError("capacity", "Stream sequence exhausted");
						head.count++;
						const row = await tx.doc(RecordItemDoc, streamKey + "." + head.count, null);
						if (row.data !== null) throw new Error("Record stream item already exists");
						row.data = storedJson<JsonRepresentation<JsonObject>>(item.data);
					}
					const work = await tx.doc(RecordWorkDoc);
					for (const item of input.writes) {
						const id = address("key", item.key);
						if (work.items[id]) work.items[id]!.fingerprint = hash(item.data);
					}
					for (const item of input.work ?? []) {
						const id = address("key", item.key);
						if (item.state === null) delete work.items[id];
						else
							work.items[id] = {
								namespace,
								key: item.key,
								state: item.state,
								fingerprint: hash(input.writes.find((row) => row.key === item.key)!.data),
							};
					}
					if (Object.keys(work.items).length > 1024 || Buffer.byteLength(JSON.stringify(work)) > 1024 * 1024)
						throw new RecordsRequestRefusedError("capacity", "Active record work capacity exceeded");
					const head = await tx.doc(RecordSequenceDoc, namespace, null);
					if (!Number.isSafeInteger(head.sequence) || head.sequence >= Number.MAX_SAFE_INTEGER)
						throw new RecordsRequestRefusedError("capacity", "Records sequence exhausted");
					head.sequence++;
					saved.receipt = { requestId: input.requestId, sequence: head.sequence, fingerprint };
					beforeCommit();
					return storedJson<RuntimeRecordsReceipt>(saved.receipt);
				});
				try {
					authority(check);
				} catch {
					throw new RecordsPublicationError();
				}
				return copy(result);
			},
			page: async (rawQuery: RuntimeRecordsQuery, check: () => void) => {
				if (!rawQuery || !name(rawQuery.stream))
					throw new RecordsRequestRefusedError("invalid", "Invalid stream query");
				const query = copy(rawQuery),
					limit = query.limit ?? 32,
					maxBytes = query.maxBytes ?? 256 * 1024;
				if (
					!Number.isSafeInteger(limit) ||
					limit < 1 ||
					limit > 128 ||
					!Number.isSafeInteger(maxBytes) ||
					maxBytes < 1024 ||
					maxBytes > 1024 * 1024
				)
					throw new RecordsRequestRefusedError("capacity", "Invalid stream page budget");
				const streamKey = address("stream", query.stream),
					binding = hash([this.#sessionId, namespace, query.stream]);
				let position: number | undefined;
				if (query.cursor !== undefined) {
					try {
						if (typeof query.cursor !== "string" || query.cursor.length > 1024) throw Error();
						const cursor = JSON.parse(Buffer.from(query.cursor, "base64url").toString("utf8"));
						if (
							!cursor ||
							cursor.binding !== binding ||
							!Number.isSafeInteger(cursor.position) ||
							cursor.position < 1
						)
							throw Error();
						position = cursor.position;
					} catch {
						throw new RecordsRequestRefusedError("invalid", "Invalid stream cursor");
					}
				}
				return read(check, async () => {
					const head = await this.#harness.snapshot(RecordStreamDoc, streamKey, BACKGROUND_CONTEXT);
					if (position === undefined) position = head?.count ?? 0;
					if (position > (head?.count ?? 0))
						throw new RecordsRequestRefusedError("invalid", "Stream cursor beyond history");
					const startCursor = position
						? Buffer.from(JSON.stringify({ binding, position })).toString("base64url")
						: null;
					const items: { position: number; data: JsonObject }[] = [];
					let bytes = 768;
					while (position > 0 && items.length < limit) {
						authority(check);
						const item = await this.#harness.snapshot(
							RecordItemDoc,
							streamKey + "." + position,
							BACKGROUND_CONTEXT,
						);
						if (!item?.data) throw new Error("Record stream has a missing item");
						const row = { position, data: item.data },
							size = Buffer.byteLength(JSON.stringify(row)) + 1;
						if (bytes + size > maxBytes) {
							if (!items.length)
								throw new RecordsRequestRefusedError("capacity", "Stream item exceeds page byte budget");
							break;
						}
						items.push(row);
						bytes += size;
						position--;
					}
					return {
						items,
						startCursor,
						cursor: position
							? Buffer.from(JSON.stringify({ binding, position })).toString("base64url")
							: null,
					};
				});
			},
		});
	}
	#store(rawOptions: RuntimeStoreOptions): RuntimeStore {
		this.#managedReady();
		if (
			!validKey(rawOptions.namespace) ||
			!Number.isSafeInteger(rawOptions.maxBytes) ||
			rawOptions.maxBytes < 1 ||
			rawOptions.maxBytes > 16 * 1024 * 1024
		)
			throw new Error("Invalid finite coordinator capacity");
		const options = copy({ namespace: rawOptions.namespace, maxBytes: rawOptions.maxBytes });
		const optionsMatch = (state: { options: RuntimeStoreOptions }) => {
			if (hash(state.options) !== hash(options)) throw new MutationDenied("Coordinator options conflict");
		};
		return Object.freeze({
			snapshot: async () => {
				this.#managedReady();
				try {
					const state = await this.#harness.snapshot(CoordinatorDoc, options.namespace, BACKGROUND_CONTEXT);
					if (!state) return copy({ version: 0, data: {} });
					optionsMatch(state);
					return copy({ version: state.version, data: state.data });
				} catch (error) {
					if (!(error instanceof MutationDenied))
						this.storageUnknown("Coordinator snapshot unknown: " + String(error));
					throw error;
				}
			},
			compareAndSet: async (expectedVersion: number, data: JsonObject, check: () => void) => {
				this.#managedReady();
				if (
					!Number.isSafeInteger(expectedVersion) ||
					expectedVersion < 0 ||
					expectedVersion === Number.MAX_SAFE_INTEGER
				)
					throw new MutationDenied("Invalid coordinator CAS version");
				if (!data || Array.isArray(data) || typeof data !== "object")
					throw new MutationDenied("Coordinator data must be a JSON object");
				json(data);
				const serialized = JSON.stringify(data);
				if (Buffer.byteLength(serialized, "utf8") > options.maxBytes)
					throw new MutationDenied("Coordinator capacity exhausted");
				const input = storedJson<JsonRepresentation<JsonObject>>(data);
				const authority = () => {
					this.#managedReady();
					try {
						check();
					} catch (error) {
						throw new MutationDenied("Coordinator authority denied: " + String(error));
					}
				};
				authority();
				const result = await this.#persist(async (tx) => {
					const fence = await tx.doc(RecordLegacyFenceDoc, options.namespace, null);
					if (fence.frozen) throw new MutationDenied("Legacy coordinator is frozen for records migration");
					const state = await tx.doc(CoordinatorDoc, options.namespace, options);
					optionsMatch(state);
					if (state.version !== expectedVersion) throw new RuntimeStoreConflict("Coordinator CAS conflict");
					authority();
					state.data = input;
					state.version++;
					return storedJson<{ version: number; data: JsonObject }>({
						version: state.version,
						data: state.data,
					});
				});
				return copy(result);
			},
		});
	}
	#invocation(ref: ConversationRef, scope: ToolInvocationScope): TaskId {
		this.#validateReference(ref);
		const route = this.#routes.get(conversationId(ref.conversationId)),
			current = route ? route.#nativeInvocations.get(scope) : undefined;
		if (
			!route ||
			!current?.active ||
			current.signal?.aborted ||
			current.api.conversationId !== conversationId(ref.conversationId)
		)
			throw new MutationDenied("Invalid/stale native task invocation scope");
		route.#control.checkInvocation(scope);
		return current.api.taskId;
	}
	#jobs(raw: RuntimeJobOptions): RuntimeJobs {
		this.#managedReady();
		if (
			!raw ||
			!validKey(raw.namespace) ||
			!Number.isSafeInteger(raw.maxJobs) ||
			raw.maxJobs < 1 ||
			raw.maxJobs > 512 ||
			!Number.isSafeInteger(raw.maxBytes) ||
			raw.maxBytes < 1024 ||
			raw.maxBytes > 1048576
		)
			throw new Error("Invalid finite backend job options");
		const options = copy({ namespace: raw.namespace, maxJobs: raw.maxJobs, maxBytes: raw.maxBytes });
		const find = async (id: string, check: () => void) => {
			checkAuthority(check);
			this.#managedReady();
			if (!validKey(id)) throw new MutationDenied("Invalid job receipt identity");
			const state = await this.#harness.snapshot(BackendJobsDoc, options.namespace, BACKGROUND_CONTEXT);
			if (!state) throw new MutationDenied("Unknown backend job receipt");
			if (hash(state.options) !== hash(options)) throw new MutationDenied("Backend job options conflict");
			let record: BackendJob;
			try {
				record = jobRecord(state, options, id);
			} catch (error) {
				if (!(error instanceof MutationDenied)) this.storageUnknown("Backend job provenance unknown");
				throw error;
			}
			checkAuthority(check);
			this.#managedReady();
			return copy(record);
		};
		const receipt = async (id: string, check: () => void) => jobReceipt(await find(id, check), id);
		return Object.freeze({
			start: async (original: RuntimeJobSpec, check: () => void) => {
				checkAuthority(check);
				if (
					!original ||
					typeof original !== "object" ||
					Object.keys(original).some(
						(key) => !["requestId", "actorId", "target", "definition", "payload"].includes(key),
					)
				)
					throw new MutationDenied("Invalid backend job input fields");
				const spec = copy({ ...original, payload: boundedJobData(original.payload) }),
					managed = this.#managedReady();
				if (!validKey(spec.requestId) || !validKey(spec.actorId) || !validKey(spec.definition))
					throw new MutationDenied("Invalid backend job input");
				const approved = managed.jobTasks.get(spec.definition);
				if (!approved) throw new MutationDenied("Unapproved backend job definition");
				this.#validateReference(spec.target);
				const id = "job-" + hash([options.namespace, spec.actorId, spec.requestId]),
					fingerprint = hash(spec);
				await this.#persist(async (tx) => {
					const state = await tx.doc(BackendJobsDoc, options.namespace, options);
					if (hash(state.options) !== hash(options)) throw new MutationDenied("Backend job options conflict");
					const old = state.jobs[id];
					if (old) {
						if (old.fingerprint !== fingerprint || old.version !== approved.definition.version)
							throw new MutationDenied("Backend job request conflict");
						jobRecord(state, options, id);
						checkAuthority(check);
						return;
					}
					this.#validateReference(spec.target);
					const native = await tx.conversation(conversationId(spec.target.conversationId));
					if (!native) throw new MutationDenied("Job Conversation missing");
					if (native.owner !== undefined) {
						const owner = await tx.task(native.owner.taskId);
						if (!owner || owner.abortRequested || owner.state.status === "terminal")
							throw new MutationDenied("Job owner task ended");
					}
					checkAuthority(check);
					checkAuthority(() => approved.definition.authorize(spec.actorId, spec.target));
					this.#managedReady();
					const taskId = await tx.createTask(
						approved.task,
						{ options, id },
						{ ownership: { kind: "conversation" }, conversationId: native.id, background: true },
					);
					state.jobs[id] = {
						spec: storedJson<BackendJob["spec"]>(spec),
						version: approved.definition.version,
						fingerprint,
						taskId: String(taskId),
						state: "queued",
						checkpoint: {},
					};
					checkJobCapacity(state);
					checkAuthority(check);
					checkAuthority(() => approved.definition.authorize(spec.actorId, spec.target));
				});
				this.#harness.resume();
				return receipt(id, check);
			},
			receipt,
			wait: async (id: string, check: () => void, signal?: AbortSignal) => {
				const saved = await find(id, check);
				if (saved.state === "queued" || saved.state === "running")
					await this.#harness.waitForTask(
						Number(saved.taskId) as TaskId,
						signal ? withAbortSignal(signal, BACKGROUND_CONTEXT) : BACKGROUND_CONTEXT,
					);
				return receipt(id, check);
			},
			abort: async (id: string, check: () => void) => {
				const saved = await find(id, check);
				if (saved.state === "queued" || saved.state === "running") {
					checkAuthority(check);
					await this.#harness.abortTask(Number(saved.taskId) as TaskId, BACKGROUND_CONTEXT);
				}
				return receipt(id, check);
			},
		});
	}
	#catalog(rawOptions: CatalogOptions): RuntimeCatalog {
		this.#managedReady();
		if (
			!validKey(rawOptions.namespace) ||
			!Number.isSafeInteger(rawOptions.maxPending) ||
			rawOptions.maxPending <= 0
		)
			throw new Error("Invalid finite catalog options");
		if (rawOptions.directoryScope !== undefined && rawOptions.directoryScope !== "host")
			throw new Error("Invalid catalog directory scope");
		const directoryRoots =
			rawOptions.directoryScope === "host" ? undefined : this.#managedReady().selectionRoots;
		const options = copy({ namespace: rawOptions.namespace, maxPending: rawOptions.maxPending });
		const seed = { ...options };
		const optionsMatch = (state: Readonly<CatalogRecord>) => {
			if (state.options.namespace !== options.namespace || state.options.maxPending !== options.maxPending)
				throw new MutationDenied("Catalog options conflict");
			if ((!state.index && !state.deliveries) || (state.index && state.deliveries))
				throw new Error("Invalid catalog layout");
		};
		const deliveryId = (spec: CatalogDeliverySpec) =>
			"catalog-" +
			hash([options.namespace, spec.principal, spec.source?.incarnation ?? null, spec.requestId]);
		const validateDelivery = (id: string, record: StoredDelivery) => {
			if (record.id !== id || deliveryId(record.spec) !== id || record.fingerprint !== hash(record.spec))
				throw new Error("Invalid retained delivery fingerprint/identity");
			return record;
		};
		const read = async () => {
			this.#managedReady();
			const state = await this.#harness.snapshot(CatalogDoc, options.namespace, BACKGROUND_CONTEXT);
			if (state) optionsMatch(state);
			return state;
		};
		const readDelivery = async (id: string, state: Readonly<CatalogRecord> | undefined) => {
			const legacy = state?.deliveries?.[id];
			if (legacy)
				return {
					namespace: options.namespace,
					record: validateDelivery(id, legacy),
					order: 0,
					previous: null,
					previousTarget: null,
				};
			if (!state?.index) return undefined;
			const doc = await this.#harness.snapshot(CatalogDeliveryDoc, id, BACKGROUND_CONTEXT);
			if (!doc?.record || doc.namespace !== options.namespace) return undefined;
			validateDelivery(id, doc.record);
			if (!Number.isSafeInteger(doc.order) || doc.order < 1 || doc.order > state.index.order)
				throw new Error("Invalid delivery order");
			return doc;
		};
		const appendDelivery = async (tx: Tx, index: CatalogIndex, record: StoredDelivery) => {
			const doc = await tx.doc(CatalogDeliveryDoc, record.id, null);
			if (doc.record) throw new Error("Delivery storage identity already exists");
			const to = record.spec.target.conversationId;
			doc.namespace = options.namespace;
			doc.record = storedJson<StoredDelivery>(record);
			doc.order = ++index.order;
			doc.previous = index.latest;
			doc.previousTarget = index.recipients[to] ?? null;
			index.latest = record.id;
			index.recipients[to] = record.id;
		};
		const mutableState = async (tx: Tx, check: () => void) => {
			checkAuthority(check);
			const state = await tx.doc(CatalogDoc, options.namespace, seed);
			optionsMatch(state);
			if (!state.index) {
				const index: CatalogIndex = { order: 0, latest: null, recipients: {}, pending: {} };
				for (const [id, record] of Object.entries(state.deliveries!)) {
					checkAuthority(check);
					validateDelivery(id, record);
					const native = await tx.submissionByRequest(
						conversationId(record.spec.target.conversationId),
						"pakka.catalog." + id,
					);
					if (!native || native.id !== record.submissionId)
						throw new Error("Legacy catalog admission provenance missing");
					await appendDelivery(tx, index, record);
					if (native.status === "queued" || native.status === "placed")
						(index.pending[record.spec.target.conversationId] ??= []).push(id);
				}
				state.index = index;
				delete state.deliveries;
				delete state.options.maxDeliveries;
			}
			checkAuthority(check);
			return state;
		};
		const view = async () => {
			const state = await read();
			return copy({
				version: state?.version ?? 0,
				members: Object.values(state?.members ?? {}),
			}) as import("./types.ts").CatalogSnapshot;
		};
		const validateRef = (ref: ConversationRef) => {
			try {
				this.#validateReference(ref);
			} catch (error) {
				throw new MutationDenied(String(error));
			}
		};
		const requireMember = (state: Readonly<CatalogRecord>, ref: ConversationRef) => {
			validateRef(ref);
			const member = Object.values(state.members).find((m) => hash(m.ref) === hash(ref));
			if (!member) throw new MutationDenied("Foreign catalog member reference");
			return member;
		};
		const configurationOriginal = (raw: CatalogConfigurationRequest): CatalogConfigurationRequest => {
			const original = storedJson<CatalogConfigurationRequest>(raw);
			const ref = original?.target,
				selection = original?.selection;
			if (
				!original ||
				Object.keys(original).sort().join(",") !== "principal,requestId,selection,target" ||
				!validKey(original.requestId) ||
				!validKey(original.principal) ||
				!ref ||
				Object.keys(ref).sort().join(",") !== "conversationId,incarnation,key,profile,sessionId" ||
				ref.sessionId !== this.#sessionId ||
				![ref.sessionId, ref.key, ref.incarnation, ref.profile].every(validKey) ||
				!selection ||
				!["agent", "profile", "composed-profile"].includes(selection.kind)
			)
				throw new MutationDenied("Invalid original configuration identity");
			try {
				conversationId(ref.conversationId);
			} catch {
				throw new MutationDenied("Invalid original Conversation identity");
			}
			if (selection.kind === "composed-profile") {
				if (Object.keys(selection).sort().join(",") !== "change,kind" || !validProfileWrite(selection.change))
					throw new MutationDenied("Invalid original composed Profile change");
			} else if (selection.kind === "profile") {
				if (Object.keys(selection).sort().join(",") !== "kind,profile" || !validKey(selection.profile))
					throw new MutationDenied("Invalid original profile selection");
			} else {
				const change = selection.change;
				if (
					Object.keys(selection).sort().join(",") !== "change,kind" ||
					!change ||
					typeof change !== "object" ||
					Array.isArray(change) ||
					!Object.keys(change).length ||
					Object.keys(change).some((key) => !["model", "cwd", "thinkingLevel"].includes(key)) ||
					(change.model !== undefined &&
						(typeof change.model !== "string" || !change.model || change.model.length > 1024)) ||
					(change.cwd !== undefined &&
						(typeof change.cwd !== "string" || !change.cwd || change.cwd.length > 8192)) ||
					(change.thinkingLevel !== undefined &&
						!["off", "minimal", "low", "medium", "high", "xhigh", "max"].includes(change.thinkingLevel))
				)
					throw new MutationDenied("Invalid original configuration selection");
			}
			return copy(original);
		};
		const configurationKey = (original: CatalogConfigurationRequest) =>
			hash([options.namespace, original.principal, original.requestId]);
		const retainConfiguration = async (
			tx: Tx,
			original: CatalogConfigurationRequest | undefined,
			ref: ConversationRef,
		) => {
			if (!original) return;
			const doc = await tx.doc(CatalogConfigurationDoc, configurationKey(original), null);
			if (doc.receipt)
				throw new MutationDenied("Configuration request identity conflict; query the original");
			doc.namespace = options.namespace;
			doc.receipt = storedJson<JsonRepresentation<CatalogConfigurationReceipt>>({
				original,
				ref,
				at: Date.now(),
			});
		};
		const configurationReceipt = async (raw: CatalogConfigurationRequest, check: () => void) => {
			this.#managedReady();
			checkAuthority(check);
			const original = configurationOriginal(raw);
			const doc = await this.#harness.snapshot(
				CatalogConfigurationDoc,
				configurationKey(original),
				BACKGROUND_CONTEXT,
			);
			checkAuthority(check);
			if (!doc) return null;
			if (doc.namespace !== options.namespace || !doc.receipt)
				throw new Error("Configuration receipt unavailable");
			if (!isDeepStrictEqual(doc.receipt.original, original))
				throw new MutationDenied("Original configuration conflict");
			return copy(doc.receipt);
		};
		const status = async (stored: StoredDelivery): Promise<DeliveryReceipt> => {
			const native = await this.#harness.submission(stored.submissionId as SubmissionId, BACKGROUND_CONTEXT);
			if (!native) {
				this.storageUnknown("Catalog native admission missing");
				throw new Error("Catalog native admission unknown");
			}
			const record = await native.status(BACKGROUND_CONTEXT);
			return copy({
				id: stored.id,
				requestId: stored.spec.requestId,
				principal: stored.spec.principal,
				source: stored.spec.source,
				target: stored.spec.target,
				status: record.status,
				...(record.entry !== undefined ? { entryId: String(record.entry) } : {}),
				...(record.status === "unanswered" ? { reason: record.reason } : {}),
			});
		};
		const find = async (id: string, check: () => void) => {
			checkAuthority(check);
			if (!validKey(id)) throw new MutationDenied("Invalid delivery receipt identity");
			const stored = (await readDelivery(id, await read()))?.record;
			if (!stored) throw new Error("Unknown delivery receipt");
			checkAuthority(check);
			return stored;
		};
		const updateMany: RuntimeCatalog["updateMany"] = async (changes, expectedVersion, check) => {
			checkAuthority(check);
			if (!changes.length || new Set(changes.map((change) => change.key)).size !== changes.length)
				throw new MutationDenied("Invalid catalog update batch");
			const batch = changes.map(({ key, data }) => {
				json(data);
				return { key, data: storedJson<StoredMember["data"]>(data) };
			});
			await this.#persist(async (tx) => {
				const state = await mutableState(tx, check);
				optionsMatch(state);
				if (state.version !== expectedVersion) throw new MutationDenied("Catalog revision conflict");
				for (const change of batch) {
					const member = state.members[change.key];
					if (!member) throw new MutationDenied("Member missing");
					if (change.data.phase === "active") {
						validateRef(member.ref);

						const route = this.#routes.get(conversationId(member.ref.conversationId));
						if (!route || route.#disposed || route.#failedReason)
							throw new MutationDenied("Member not ready");
						if (member.ownerTaskId !== undefined) {
							const owner = await tx.task(Number(member.ownerTaskId) as TaskId);
							if (!owner || owner.abortRequested || owner.state.status === "terminal")
								throw new MutationDenied("Member owner task ended");
						}
					}
				}
				checkAuthority(check);
				this.#managedReady();
				for (const change of batch) state.members[change.key]!.data = change.data;
				state.version++;
			});
			return view();
		};
		return Object.freeze({
			configurationReceipt,
			snapshot: view,
			lookupRequest: async (original: CatalogDeliverySpec, check: () => void) => {
				checkAuthority(check);
				if (
					!original ||
					!validKey(original.requestId) ||
					!validKey(original.principal) ||
					typeof original.text !== "string" ||
					!original.text.trim() ||
					!["prompt", "steer", "followUp"].includes(original.mode)
				)
					throw new MutationDenied("Invalid original request");
				const spec = copy(original),
					state = await read();
				if (!state) throw new MutationDenied("Original catalog missing");
				// A retained delivery keeps its original target. Authorize the current member,
				// then compare the full original route to the stored request below.
				const current = Object.values(state.members).find(
					({ ref }) =>
						ref.key === spec.target.key &&
						ref.sessionId === spec.target.sessionId &&
						ref.conversationId === spec.target.conversationId,
				)?.ref;
				if (!current) throw new MutationDenied("Foreign catalog member reference");
				requireMember(state, current);
				if (spec.source) requireMember(state, spec.source);
				const stored = (await readDelivery(deliveryId(spec), state))?.record;
				checkAuthority(check);
				if (!stored) return null;
				const identity = (value: CatalogDeliverySpec) => ({
					requestId: value.requestId,
					principal: value.principal,
					source: value.source,
					target: value.target,
					text: value.text,
					mode: value.mode,
					replyTo: value.replyTo ?? null,
				});
				if (hash(identity(stored.spec)) !== hash(identity(spec)))
					throw new MutationDenied("Original delivery payload/route identity conflict");
				const value = await status(stored);
				checkAuthority(check);
				return value;
			},
			lookupReceipt: async (id: string, check: () => void) => {
				checkAuthority(check);
				if (!validKey(id)) throw new MutationDenied("Invalid delivery receipt identity");
				const stored = (await readDelivery(id, await read()))?.record;
				checkAuthority(check);
				if (!stored) return null;
				const value = await status(stored);
				checkAuthority(check);
				return value;
			},
			history: async (
				query: import("./types.ts").CatalogHistoryQuery,
				check: () => void,
				accepts?: (spec: CatalogDeliverySpec) => boolean,
			) => {
				checkAuthority(check);
				if (
					!query ||
					Object.keys(query).some((key) => !["limit", "cursor"].includes(key)) ||
					!Number.isSafeInteger(query.limit ?? 32) ||
					(query.limit ?? 32) < 1 ||
					(query.limit ?? 32) > 64 ||
					(query.cursor !== undefined && !validKey(query.cursor))
				)
					throw new MutationDenied("Invalid bounded history query/limit");
				const state = await read();
				checkAuthority(check);
				const allowed = (row: StoredDelivery) => {
					checkAuthority(check);
					const result = accepts ? accepts(copy(row.spec)) : true;
					if (typeof result !== "boolean") throw new MutationDenied("History scope must be synchronous");
					return result;
				};
				const limit = query.limit ?? 32;
				let rows: StoredDelivery[] = [];
				if (!state?.index) {
					rows = Object.values(state?.deliveries ?? {})
						.reverse()
						.filter(allowed);
					const boundary = query.cursor === undefined ? -1 : rows.findIndex((row) => row.id === query.cursor);
					if (query.cursor !== undefined && boundary < 0)
						throw new MutationDenied("Invalid history cursor for current scope");
					rows = rows.slice(boundary + 1, boundary + limit + 2);
				} else {
					let next = state.index.latest,
						order = state.index.order + 1;
					if (query.cursor !== undefined) {
						const cursor = await readDelivery(query.cursor, state);
						if (!cursor?.record || !allowed(cursor.record))
							throw new MutationDenied("Invalid history cursor for current scope");
						next = cursor.previous;
						order = cursor.order;
					}
					while (next && rows.length <= limit) {
						checkAuthority(check);
						const doc = await readDelivery(next, state);
						if (!doc?.record || doc.order >= order)
							throw new Error("Catalog history index missing or invalid");
						if (allowed(doc.record)) rows.push(doc.record);
						next = doc.previous;
						order = doc.order;
					}
				}
				const selected = rows.slice(0, limit);
				const items: import("./types.ts").CatalogDeliveryObservation[] = [];
				for (const row of selected) {
					checkAuthority(check);
					if (row.at !== undefined && (!Number.isSafeInteger(row.at) || row.at < 0))
						throw new Error("Invalid persisted delivery observation time");
					const receipt = await status(row);
					checkAuthority(check);
					items.push({
						receipt,
						text: row.spec.text,
						mode: row.spec.mode,
						...(row.at !== undefined ? { at: row.at } : {}),
						...(row.spec.initiator ? { initiator: row.spec.initiator } : {}),
						...(row.spec.replyTo ? { replyTo: row.spec.replyTo } : {}),
					});
				}
				checkAuthority(check);
				return copy({
					items,
					...(rows.length > limit && selected.length ? { nextCursor: selected.at(-1)!.id } : {}),
				});
			},
			received: async (ref: ConversationRef, check: () => void) => {
				checkAuthority(check);
				const state = await read();
				if (!state) throw new MutationDenied("Catalog member missing");
				requireMember(state, ref);
				const incoming: DeliveryReceipt[] = [];
				if (!state.index) {
					for (const stored of Object.values(state.deliveries!)) {
						if (hash(stored.spec.target) !== hash(ref)) continue;
						checkAuthority(check);
						incoming.push(await status(stored));
					}
				} else {
					let next: string | null = state.index.recipients[ref.conversationId] ?? null,
						order = state.index.order + 1;
					while (next) {
						checkAuthority(check);
						const doc = await readDelivery(next, state);
						if (
							!doc?.record ||
							doc.order >= order ||
							doc.record.spec.target.conversationId !== ref.conversationId
						)
							throw new Error("Catalog recipient index missing or invalid");
						if (hash(doc.record.spec.target) === hash(ref)) incoming.push(await status(doc.record));
						next = doc.previousTarget;
						order = doc.order;
					}
					incoming.reverse();
				}
				checkAuthority(check);
				return copy(incoming);
			},
			updateMany,
			checkInvocation: (ref: ConversationRef, scope: ToolInvocationScope) => {
				this.#invocation(ref, scope);
			},
			enroll: async (rawSpecs: readonly CatalogEnroll[], check: () => void) => {
				checkAuthority(check);
				let modelReadiness: "ready" | "unavailable" | undefined;
				if (
					Array.isArray(rawSpecs) &&
					rawSpecs.some(
						(s) =>
							s &&
							(s.configuration?.model !== undefined ||
								s.configuration?.thinkingLevel !== undefined ||
								s.inherit !== undefined ||
								s.fork !== undefined),
					)
				) {
					modelReadiness = await this.#prepareModels();
					checkAuthority(check);
				}
				if (
					!Array.isArray(rawSpecs) ||
					rawSpecs.length === 0 ||
					new Set(rawSpecs.map((s) => s.key)).size !== rawSpecs.length
				)
					throw new Error("Invalid member batch");
				const specs = rawSpecs.map((s) => {
					if (!validKey(s.key)) throw new Error("Invalid member key");
					const profile = s.profile ?? "default";
					const configuredProfile = this.#managedReady().profiles.get(profile);
					if (!configuredProfile) throw new Error("Unapproved runtime profile");
					const lifetime = s.lifetime ?? "persistent";
					if (!["persistent", "temporary", "task-bound", "background"].includes(lifetime))
						throw new Error("Invalid member lifetime");
					const taskId =
						lifetime === "persistent"
							? undefined
							: s.invocation && s.source
								? this.#invocation(s.source, s.invocation)
								: undefined;
					if (lifetime !== "persistent" && taskId === undefined)
						throw new Error("Native task invocation required");
					json(s.data);
					const configuration = s.configuration === undefined ? undefined : copy(s.configuration);
					if (configuration !== undefined) {
						if (
							!configuration ||
							typeof configuration !== "object" ||
							Array.isArray(configuration) ||
							!Object.keys(configuration).length ||
							Object.keys(configuration).some((key) => !["model", "cwd", "thinkingLevel"].includes(key))
						)
							throw new Error("Invalid initial configuration");
						if (
							(configuration.model !== undefined || configuration.thinkingLevel !== undefined) &&
							(modelReadiness ?? this.#modelCatalogReadiness()) !== "ready"
						)
							throw new ModelCatalogUnavailableError();
						if (configuration.model !== undefined && !this.#approvedModel(configuration.model))
							throw new Error("Unconfigured initial model");
						if (configuration.cwd !== undefined) approvedDirectory(configuration.cwd, directoryRoots);
						if (
							configuration.thinkingLevel !== undefined &&
							!this.#approvedThinking(
								configuration.model ?? configuredProfile.model,
								configuration.thinkingLevel,
							)
						)
							throw new Error("Unsupported initial thinking level");
					}
					return {
						key: s.key,
						profile,
						initialRetryPolicy: s.initialRetryPolicy === undefined ? undefined : copy(s.initialRetryPolicy),
						data: storedJson<JsonObject>(s.data),
						lifetime,
						taskId,
						source: s.source ? copy(s.source) : undefined,
						invocation: s.invocation,
						fork: s.fork ? copy(s.fork) : undefined,
						expectedCwd: s.expectedCwd,
						inherit: s.inherit ? copy(s.inherit) : undefined,
						configuration,
					};
				});
				const committed = await this.#persist(async (tx) => {
					const state = await mutableState(tx, check),
						runtime = await tx.doc(RuntimeDoc);
					optionsMatch(state);
					if (specs.some((s) => Object.hasOwn(state.members, s.key)))
						throw new MutationDenied("Member already exists");
					if (exceedsSessionLimit(runtime.conversationCount, runtime.limits.maxConversations, specs.length))
						throw new MutationDenied("Session Conversation limit exhausted");
					for (const spec of specs) if (spec.source) validateRef(spec.source);

					for (const spec of specs)
						if (spec.taskId !== undefined) {
							const native = await tx.task(spec.taskId);
							if (!native || native.abortRequested || native.state.status !== "running")
								throw new MutationDenied("Native owner task ended");
							if (this.#invocation(spec.source!, spec.invocation!) !== spec.taskId)
								throw new MutationDenied("Native owner changed");
						}
					const inherited = new Map<
						string,
						{
							model?: { provider: string; modelId: string };
							cwd?: string;
							thinkingLevel?: ModelThinkingLevel;
						}
					>();
					for (const spec of specs) {
						const inheritedRef =
							spec.inherit ??
							(spec.fork && spec.fork.source.profile === spec.profile ? spec.fork.source : undefined);
						if (inheritedRef) {
							validateRef(inheritedRef);
							const source = requireMember(state, inheritedRef);
							if (source.data.phase !== "active") throw new MutationDenied("Inheritance source inactive");
							const agent = await tx.doc(AgentDoc, conversationId(inheritedRef.conversationId));
							const selection = agent.model
								? this.#options.models
									? modelKey({ provider: agent.model.provider, id: agent.model.modelId })
									: agent.model.modelId
								: "";
							if (agent.model && this.#modelCatalogReadiness() !== "ready")
								throw new ModelCatalogUnavailableError();
							if (agent.model ? !this.#approvedModel(selection) : !this.#options.models)
								throw new MutationDenied("Unapproved inherited model");
							const directory = await tx.doc(
								ConversationDirectoryDoc,
								conversationId(inheritedRef.conversationId),
							);
							inherited.set(spec.key, {
								model: agent.model
									? { provider: agent.model.provider, modelId: agent.model.modelId }
									: undefined,
								cwd: approvedDirectory(
									agent.cwd,
									directory.cwd === agent.cwd ? undefined : this.#managedReady().selectionRoots,
								),
								thinkingLevel: agent.thinkingLevel,
							});
						}
					}
					for (const spec of specs)
						if (spec.fork) {
							validateRef(spec.fork.source);
							const source = requireMember(state, spec.fork.source);
							if (source.data.phase !== "active" || spec.lifetime !== "persistent")
								throw new MutationDenied("Fork source inactive or lifetime unsupported");
							const native = await tx.conversation(conversationId(spec.fork.source.conversationId));
							if (!native || native.owner)
								throw new MutationDenied("Task-owned fork requires explicit new ownership");
							const entry = await tx.entry(Number(spec.fork.entryId) as EntryId);
							if (
								!entry ||
								!(
									await tx.scanEntries(
										{ conversationId: native.id, minEntryId: entry.id, maxEntryId: entry.id },
										1,
									)
								).items.length
							)
								throw new MutationDenied("Invalid fork cutoff");
							if ((await tx.doc(LiveDoc, native.id)).run) throw new MutationDenied("Fork source busy");
						}
					checkAuthority(check);
					this.#managedReady();
					const members: StoredMember[] = [];
					for (const spec of specs) {
						const resourceKey = "catalog-" + hash([options.namespace, spec.key]).slice(0, 40);
						if (Object.hasOwn(runtime.resources, resourceKey))
							throw new MutationDenied("Runtime member key conflict");
						let ownerTaskId = spec.taskId;
						if (spec.lifetime === "background")
							ownerTaskId = await tx.createTask(
								BackgroundAnchor,
								{},
								{
									ownership: { kind: "conversation" },
									conversationId: conversationId(spec.source!.conversationId),
									background: true,
								},
							);
						const ownership: ConversationOwnership =
							ownerTaskId === undefined ? { kind: "ownerless" } : { kind: "task", taskId: ownerTaskId };
						const created = spec.fork
							? await tx.forkConversation(
									conversationId(spec.fork.source.conversationId),
									Number(spec.fork.entryId) as EntryId,
									{ ownership },
								)
							: await tx.createConversation({ ownership });
						const profile = this.#managedReady().profiles.get(spec.profile)!;
						const extension = this.#registry!.snapshot().extension(
							spec.profile === "default" ? "pakka-core-extension" : "pakka-profile-" + spec.profile,
						)!;
						const selectedCwd =
							spec.configuration?.cwd === undefined
								? inherited.get(spec.key)?.cwd
								: approvedDirectory(spec.configuration.cwd, directoryRoots);
						const cwd = selectedCwd ?? approvedDirectory(profile.cwd, directoryRoots);
						if (spec.expectedCwd !== undefined && cwd !== spec.expectedCwd)
							throw new MutationDenied("Directory changed");
						await configure(tx, created.id, {
							model: modelReference(profile, profile.model),
							extensions: [extension],
							instructions: profile.systemPrompt,
							thinkingLevel: profile.thinkingLevel,
							...(inherited.get(spec.key) ?? {}),
							cwd,
							...(spec.configuration?.model === undefined
								? {}
								: {
										model: modelReference(profile, spec.configuration.model),
									}),
							...(spec.configuration?.thinkingLevel === undefined
								? {}
								: { thinkingLevel: spec.configuration.thinkingLevel }),
						});
						if (selectedCwd !== undefined) {
							const directory = await tx.doc(ConversationDirectoryDoc, created.id);
							if (approvedDirectory(selectedCwd) !== selectedCwd)
								throw new MutationDenied("Directory changed");
							directory.cwd = selectedCwd;
						}
						const ref = {
							key: resourceKey,
							sessionId: this.#sessionId,
							conversationId: String(created.id),
							incarnation: randomUUID(),
							profile: spec.profile,
						};
						runtime.resources[resourceKey] = ref;
						if (spec.initialRetryPolicy) {
							if (!validPolicy(spec.initialRetryPolicy)) throw new MutationDenied("Invalid retry policy");
							const target = await tx.doc(RetryPolicyDoc, retrySettingsKey("", ref), null);
							target.policy = storedJson(spec.initialRetryPolicy);
							target.personal = true;
							target.revision = randomUUID();
						}
						runtime.conversationCount++;
						const member: StoredMember = {
							creation: storedJson({
								source: spec.source ?? null,
								kind: spec.fork ? "fork" : "create",
								at: Date.now(),
								...(spec.fork ? { fork: spec.fork } : {}),
							}),
							key: spec.key,
							ref,
							lifetime: spec.lifetime,
							...(ownerTaskId !== undefined ? { ownerTaskId: String(ownerTaskId) } : {}),
							data: spec.data as StoredMember["data"],
						};
						state.members[spec.key] = member;
						members.push(member);
					}
					checkAuthority(check);
					for (const { expectedCwd } of specs)
						if (expectedCwd !== undefined && approvedDirectory(expectedCwd, directoryRoots) !== expectedCwd)
							throw new MutationDenied("Directory changed");
					state.version++;
					return copy(members);
				});
				return committed;
			},
			update: (key: string, data: JsonObject, expectedVersion: number, check: () => void) =>
				updateMany([{ key, data }], expectedVersion, check),
			configureAgent: async (
				ref: ConversationRef,
				raw: ConversationConfigurationChange,
				check: () => void,
				request?: CatalogConfigurationIdentity,
				expectedCwd?: string,
			) => {
				let committed = false;
				try {
					const original =
						request &&
						configurationOriginal({
							requestId: request.requestId,
							principal: request.principal,
							target: ref,
							selection: { kind: "agent", change: raw },
						});
					checkAuthority(check);
					validateRef(ref);
					const change = copy(raw);
					const route = this.#routes.get(conversationId(ref.conversationId));
					if (!route || route.#disposed || route.#failedReason) throw new MutationDenied("Member not ready");
					if (
						change &&
						typeof change === "object" &&
						!Array.isArray(change) &&
						(Object.hasOwn(change, "model") || Object.hasOwn(change, "thinkingLevel"))
					) {
						const modelReadiness = await route.#prepareModels();
						checkAuthority(check);
						if (modelReadiness !== "ready") throw new ModelCatalogUnavailableError();
					}
					if (
						!change ||
						typeof change !== "object" ||
						Array.isArray(change) ||
						!Object.keys(change).length ||
						Object.keys(change).some((key) => !["model", "cwd", "thinkingLevel"].includes(key)) ||
						(Object.hasOwn(change, "thinkingLevel") &&
							!this.#approvedThinking(change.model ?? route.#options.model, change.thinkingLevel)) ||
						(Object.hasOwn(change, "model") &&
							(typeof change.model !== "string" || !this.#approvedModel(change.model)))
					)
						throw new MutationDenied("Unapproved configuration change");
					const cwd = Object.hasOwn(change, "cwd")
						? approvedDirectory(change.cwd, directoryRoots)
						: undefined;
					const configured = await this.#persist(async (tx) => {
						const state = await mutableState(tx, check),
							runtime = await tx.doc(RuntimeDoc);
						optionsMatch(state);

						const found = requireMember(state, ref),
							to = conversationId(ref.conversationId);
						if (
							found.data.phase !== "active" ||
							(await tx.doc(LiveDoc, to)).run ||
							(await tx.doc(InboxDoc, to)).items.length
						)
							throw new MutationDenied("Configure requires active idle member");
						checkAuthority(check);
						if (
							(expectedCwd !== undefined && expectedCwd !== cwd) ||
							(cwd !== undefined && approvedDirectory(cwd, directoryRoots) !== cwd)
						)
							throw new MutationDenied("Directory changed");
						await configure(tx, to, {
							...(change.model !== undefined
								? {
										model: modelReference(route.#options, change.model),
									}
								: {}),
							...(cwd !== undefined ? { cwd } : {}),
							...(change.thinkingLevel !== undefined ? { thinkingLevel: change.thinkingLevel } : {}),
						});
						if (cwd !== undefined) (await tx.doc(ConversationDirectoryDoc, to)).cwd = cwd;
						checkAuthority(check);
						const next = { ...ref, incarnation: randomUUID() };
						await retainConfiguration(tx, original, next);
						checkAuthority(check);
						runtime.resources[ref.key] = next;
						state.members[found.key]!.ref = next;
						state.version++;
						return storedJson<StoredMember>(state.members[found.key]);
					});
					committed = true;
					route.#contextSlots.clear();
					route.#feed.close();
					route.#options = {
						...route.#options,
						...(change.model !== undefined ? { model: change.model } : {}),
						...(cwd !== undefined ? { cwd } : {}),
						...(change.thinkingLevel !== undefined ? { thinkingLevel: change.thinkingLevel } : {}),
					};
					route.#control.configurationChanged();
					await route.refreshCache();
					return configured;
				} catch (error) {
					if (!committed && error instanceof MutationDenied)
						throw new ConfigurationChangeRefusedError(error.message);
					throw error;
				}
			},
			configureProfile: async (
				ref: ConversationRef,
				raw: ConversationProfileWrite,
				check: () => void,
				request: CatalogConfigurationIdentity,
				expectedCwd?: string,
			) => {
				let committed = false;
				try {
					const original = configurationOriginal({
						...request,
						target: ref,
						selection: { kind: "composed-profile", change: raw },
					});
					if (original.selection.kind !== "composed-profile")
						throw new MutationDenied("Invalid Profile operation");
					const { values, metadata } = original.selection.change;
					checkAuthority(check);
					validateRef(ref);
					const to = conversationId(ref.conversationId);
					const route = this.#routes.get(to);
					if (!route || route.#disposed || route.#failedReason) throw new MutationDenied("Member not ready");
					const managed = this.#managedReady();
					const base = managed.profiles.get(ref.profile)!;
					const model = values.model || base.model;
					const thinking = values.thinkingLevel;
					if (model || thinking !== null) {
						const readiness = await route.#prepareModels();
						checkAuthority(check);
						if (readiness !== "ready") throw new ModelCatalogUnavailableError();
					}
					if (
						(model && !this.#approvedModel(model)) ||
						(thinking !== null && !this.#approvedThinking(model, thinking))
					)
						throw new MutationDenied("Profile model or Thinking level is incompatible");
					const cwd = approvedDirectory(values.cwd ?? base.cwd, directoryRoots);
					const checkDirectory = () => {
						if (
							(expectedCwd !== undefined && expectedCwd !== cwd) ||
							approvedDirectory(values.cwd ?? base.cwd, directoryRoots) !== cwd
						)
							throw new MutationDenied("Directory changed");
					};
					const member = await this.#persist(async (tx) => {
						const state = await mutableState(tx, check),
							runtime = await tx.doc(RuntimeDoc);
						const found = requireMember(state, ref);
						if (
							found.data.phase !== "active" ||
							(await tx.doc(LiveDoc, to)).run ||
							(await tx.doc(InboxDoc, to)).items.length
						)
							throw new MutationDenied("Configure requires active idle member");
						checkAuthority(check);
						checkDirectory();
						const registry = this.#registry!.snapshot();
						const permittedFacets = managed.agentFacets.filter((facet) =>
							facet.profiles.includes(ref.profile),
						);
						const selected = values.plugins;
						const names =
							selected === null
								? [profileExtensionName(ref.profile)]
								: [
										profileBaseName(ref.profile),
										...permittedFacets
											.filter((facet) => selected.includes(facet.id))
											.map((facet) => profileFacetName(facet.id)),
									];
						await configure(tx, to, {
							model: modelReference(base, model) ?? null,
							thinkingLevel: thinking,
							cwd,
							instructions: values.instructions,
							extensions: names.map((name) => registry.extension(name)!),
						});
						(await tx.doc(ConversationDirectoryDoc, to)).cwd = cwd;
						(await tx.doc(ComposedProfileDoc, to)).saved = storedJson<
							JsonRepresentation<ConversationProfileWrite>
						>({ values, metadata });
						const next = { ...ref, incarnation: randomUUID() };
						await retainConfiguration(tx, original, next);
						checkAuthority(check);
						checkDirectory();
						runtime.resources[ref.key] = next;
						state.members[found.key]!.ref = next;
						state.version++;
						return storedJson<StoredMember>(state.members[found.key]);
					});
					committed = true;
					route.#contextSlots.clear();
					route.#feed.close();
					route.#selectedSkills = copy(values.skills);
					route.#options = { ...route.#options, model, cwd, thinkingLevel: thinking ?? undefined };
					route.#control.configurationChanged();
					await route.refreshCache();
					return member;
				} catch (error) {
					if (!committed && error instanceof MutationDenied)
						throw new ConfigurationChangeRefusedError(error.message);
					throw error;
				}
			},
			configure: async (
				ref: ConversationRef,
				profileId: string,
				check: () => void,
				request?: CatalogConfigurationIdentity,
				expectedCwd?: string,
			) => {
				let committed = false;
				try {
					const original =
						request &&
						configurationOriginal({
							requestId: request.requestId,
							principal: request.principal,
							target: ref,
							selection: { kind: "profile", profile: profileId },
						});
					checkAuthority(check);
					validateRef(ref);
					const profile = this.#managedReady().profiles.get(profileId);
					if (!profile) throw new MutationDenied("Unapproved runtime profile");
					const route = this.#routes.get(conversationId(ref.conversationId));
					if (!route || route.#disposed || route.#failedReason) throw new MutationDenied("Member not ready");
					const configured = await this.#persist(async (tx) => {
						const state = await mutableState(tx, check),
							runtime = await tx.doc(RuntimeDoc);
						optionsMatch(state);

						const found = requireMember(state, ref),
							to = conversationId(ref.conversationId);
						if (
							found.data.phase !== "active" ||
							(await tx.doc(LiveDoc, to)).run ||
							(await tx.doc(InboxDoc, to)).items.length
						)
							throw new MutationDenied("Configure requires active idle member");
						checkAuthority(check);
						const extension = this.#registry!.snapshot().extension(
							profileId === "default" ? "pakka-core-extension" : "pakka-profile-" + profileId,
						)!;
						const cwd = approvedDirectory(profile.cwd, directoryRoots);
						if (expectedCwd !== undefined && expectedCwd !== cwd)
							throw new MutationDenied("Directory changed");
						await configure(tx, to, {
							model: modelReference(profile, profile.model),
							extensions: [extension],
							instructions: profile.systemPrompt,
							thinkingLevel: profile.thinkingLevel,
							cwd,
						});
						(await tx.doc(ConversationDirectoryDoc, to)).cwd = null;
						(await tx.doc(ComposedProfileDoc, to)).saved = null;
						checkAuthority(check);
						const next = { ...ref, incarnation: randomUUID(), profile: profileId };
						await retainConfiguration(tx, original, next);
						checkAuthority(check);
						if (expectedCwd !== undefined && approvedDirectory(cwd, directoryRoots) !== cwd)
							throw new MutationDenied("Directory changed");
						runtime.resources[ref.key] = next;
						state.members[found.key]!.ref = next;
						state.version++;
						return { member: storedJson<StoredMember>(state.members[found.key]), cwd };
					});
					committed = true;
					route.#contextSlots.clear();
					route.#feed.close();
					route.#selectedSkills = undefined;
					route.#options = { ...profile, cwd: configured.cwd };
					route.#control.configurationChanged();
					await route.refreshCache();
					return configured.member;
				} catch (error) {
					if (!committed && error instanceof MutationDenied)
						throw new ConfigurationChangeRefusedError(error.message);
					throw error;
				}
			},
			deliver: async (original: CatalogDeliverySpec, check: () => void) => {
				checkAuthority(check);
				if (this.#options.prepareModels) {
					await this.#prepareModels();
					checkAuthority(check);
				}
				if (
					!validKey(original.requestId) ||
					!validKey(original.principal) ||
					(original.replyTo !== undefined && !validKey(original.replyTo)) ||
					(original.initiator !== undefined &&
						(!original.initiator ||
							Object.keys(original.initiator).some((k) => !["kind", "id"].includes(k)) ||
							!["agent", "human", "service"].includes(original.initiator.kind) ||
							!validKey(original.initiator.id))) ||
					typeof original.text !== "string" ||
					!original.text.trim() ||
					!["prompt", "steer", "followUp"].includes(original.mode)
				)
					throw new Error("Invalid delivery input");
				const spec = storedJson<StoredDelivery["spec"]>(original);
				const id =
					"catalog-" +
					hash([options.namespace, spec.principal, spec.source?.incarnation ?? null, spec.requestId]);
				const requestId = "pakka.catalog." + id,
					fingerprint = hash(spec);
				let committed: StoredDelivery;
				try {
					committed = await this.#persist(async (tx) => {
						const state = await mutableState(tx, check);
						optionsMatch(state);
						const target = requireMember(state, spec.target);
						if (spec.source) {
							const source = requireMember(state, spec.source);
							if (source.data.phase !== "active") throw new MutationDenied("Source admission inactive");
							if (source.ownerTaskId !== undefined) {
								const owner = await tx.task(Number(source.ownerTaskId) as TaskId);

								if (!owner || owner.abortRequested || owner.state.status === "terminal")
									throw new MutationDenied("Source owner task ended");
							}
							const from = this.#routes.get(conversationId(spec.source.conversationId));
							if (!from || from.#disposed || from.#failedReason)
								throw new MutationDenied("Source Conversation not ready");
						}
						const saved = await tx.doc(CatalogDeliveryDoc, id, null);
						const old = saved.namespace === options.namespace ? saved.record : null;
						if (old) {
							validateDelivery(id, old);
							const admission = (value: CatalogDeliverySpec) => {
								const payload = { ...value };
								delete payload.initiator;
								if (old.at === undefined && old.spec.replyTo === undefined) delete payload.replyTo;
								return payload;
							};
							if (hash(admission(old.spec)) !== hash(admission(spec)))
								throw new MutationDenied("Delivery payload/mode/target conflict");
							checkAuthority(check);
							return storedJson<StoredDelivery>(old);
						}
						if (spec.replyTo) {
							const reply = await tx.doc(CatalogDeliveryDoc, spec.replyTo, null);
							const original =
								reply.namespace === options.namespace && reply.record
									? validateDelivery(spec.replyTo, reply.record).spec
									: undefined;
							const logical = (a: ConversationRef, b: ConversationRef) =>
								a.sessionId === b.sessionId && a.conversationId === b.conversationId;
							if (
								!original?.source ||
								!spec.source ||
								!logical(original.target, spec.source) ||
								!logical(original.source, spec.target)
							)
								throw new MutationDenied("Reply association does not match original endpoints");
						}
						if (target.data.phase !== "active") throw new MutationDenied("Recipient admission inactive");
						if (target.ownerTaskId !== undefined) {
							const owner = await tx.task(Number(target.ownerTaskId) as TaskId);
							if (
								!owner ||
								owner.abortRequested ||
								owner.state.status === "terminal" ||
								(owner.state.status === "completing" && owner.state.outcome.status !== "completed")
							)
								throw new MutationDenied("Recipient owner task ended");
						}
						const to = conversationId(target.ref.conversationId),
							live = await tx.doc(LiveDoc, to),
							inbox = await tx.doc(InboxDoc, to);
						if (live.run && spec.mode === "prompt")
							throw new MutationDenied("Recipient busy; explicit steer/followUp required");
						if (!live.run && inbox.items.length)
							throw new MutationDenied("Recipient has unresolved inbox boundary");
						const pending: string[] = [];
						for (const retainedId of state.index!.pending[String(to)] ?? []) {
							checkAuthority(check);
							const existing = await tx.submissionByRequest(to, "pakka.catalog." + retainedId);
							if (!existing) throw new Error("Catalog admission provenance missing");
							if (existing.status === "placed" || existing.status === "queued") pending.push(retainedId);
						}
						if (pending.length >= options.maxPending)
							throw new MutationDenied("Recipient pending delivery limit exhausted");
						const existing = await tx.submissionByRequest(to, requestId);
						if (existing) throw new Error("Native admission exists without catalog fingerprint");
						const route = this.#routes.get(to);
						if (!route || route.#disposed || route.#failedReason) throw new ConversationUnavailableError();
						checkAuthority(check);
						this.#managedReady();
						let submissionId: SubmissionId;
						if (live.run) {
							const sub = await tx.createSubmission({
								conversationId: to,
								requestId,
								type: "input",
								status: "queued",
							});
							submissionId = sub.id;
							inbox.items.push({
								id: sub.id,
								mode: spec.mode === "steer" ? "steer" : "followUp",
								content: spec.text,
							});
						} else {
							const entry = await tx.appendEntry(UserEntry, to, {
								model: [{ role: "user", content: spec.text, timestamp: Date.now() }],
							});
							const sub = await tx.createSubmission({
								conversationId: to,
								requestId,
								type: "input",
								status: "placed",
								entry: entry.id,
							});
							submissionId = sub.id;
							const taskId = await tx.createTask(
								GenerationTask,
								{},
								{ ownership: { kind: "conversation" }, conversationId: to },
							);
							live.run = { taskId, inputs: [sub.id], turns: 0, first: entry.id };
							delete live.runFailure;
							await registerPrimary(
								tx,
								to,
								sub.id,
								id,
								entry.id,
								spec.source === null ? { principal: spec.principal, target: spec.target } : undefined,
							);
						}
						checkAuthority(check);
						const record: StoredDelivery = { id, spec, fingerprint, submissionId, at: Date.now() };
						await appendDelivery(tx, state.index!, record);
						state.index!.pending[String(to)] = [...pending, id];
						state.version++;
						return copy(record);
					});
				} catch (error) {
					if (!this.#managed?.failure) throw error;
					return copy({
						id,
						requestId: spec.requestId,
						principal: spec.principal,
						source: spec.source,
						target: spec.target,
						status: "unknown" as const,
						reason: String(error),
					});
				}
				this.#harness.resume();
				return status(committed);
			},
			receipt: async (id: string, check: () => void) => {
				const stored = await find(id, check);
				const value = await status(stored);
				checkAuthority(check);
				return value;
			},
			wait: async (id: string, check: () => void, signal?: AbortSignal) => {
				const stored = await find(id, check);
				const native = await this.#harness.submission(
					stored.submissionId as SubmissionId,
					BACKGROUND_CONTEXT,
				);
				if (!native) throw new Error("Native admission missing");
				await native.wait(signal ? withAbortSignal(signal, BACKGROUND_CONTEXT) : BACKGROUND_CONTEXT);
				checkAuthority(check);
				await this.#routes.get(conversationId(stored.spec.target.conversationId))?.refreshCache();
				return status(stored);
			},
			withdraw: async (id: string, check: () => void) => {
				const stored = await find(id, check);
				await this.#persist(async (tx) => {
					const to = conversationId(stored.spec.target.conversationId),
						inbox = await tx.doc(InboxDoc, to),
						record = await tx.submissionByRequest(to, "pakka.catalog." + stored.id);
					if (!record) throw new Error("Native admission missing");
					checkAuthority(check);
					if (record.status === "queued") {
						tx.settleSubmission(record.id, { status: "unanswered", reason: "aborted" });
						inbox.items = inbox.items.filter((item) => item.id !== record.id);
					}
				});
				return status(stored);
			},
			stop: async (ref: ConversationRef, check: () => void) => {
				validateRef(ref);
				checkAuthority(check);
				const route = this.#routes.get(conversationId(ref.conversationId));
				if (!route) throw new Error("Recipient not attached");
				const state = await read(),
					member = state && requireMember(state, ref);
				checkAuthority(check);
				if (member?.lifetime === "background" && member.ownerTaskId !== undefined) {
					const id = Number(member.ownerTaskId) as TaskId;
					await this.#harness.abortTask(id, BACKGROUND_CONTEXT);
					await this.#harness.waitForTask(id, BACKGROUND_CONTEXT);
				}
				await route.#conversation.abort(BACKGROUND_CONTEXT, { background: true });
				checkAuthority(check);
				await route.refreshCache();
			},
			readiness: async (ref: ConversationRef) => {
				validateRef(ref);
				const route = this.#routes.get(conversationId(ref.conversationId));
				if (!route || route.#disposed || route.#failedReason)
					return copy({
						phase: "failed" as const,
						reason: (route ? route.#failedReason : undefined) ?? "Recipient not attached",
					});
				const state = await read(),
					member = state && requireMember(state, ref);
				if (member?.ownerTaskId !== undefined) {
					const task = await this.#harness.getTask(Number(member.ownerTaskId) as TaskId, BACKGROUND_CONTEXT);
					if (!task || task.abortRequested || task.state.status === "terminal")
						return copy({ phase: "ended" as const });
				}
				await route.refreshCache();
				return copy({
					phase: route.#failedReason ? ("failed" as const) : ("ready" as const),
					...(route.#failedReason ? { reason: route.#failedReason } : {}),
				});
			},
		});
	}
	storageUnknown(reason: string): void {
		this.#failSession(new Error(reason));
	}
	#failSession(error: Error): void {
		if (this.#managed) this.#managed.failure ??= error.message;
		for (const adapter of this.#routes.values()) adapter.markFailed(error);
	}
	async #persist<T>(change: (tx: Tx) => Promise<T>): Promise<T> {
		try {
			return await this.#harness.commit(change, BACKGROUND_CONTEXT);
		} catch (error) {
			if (!(error instanceof MutationDenied))
				this.#failSession(error instanceof Error ? error : new Error(String(error)));
			throw error;
		}
	}
	async #reserveAttempt(
		kind: "primary" | "auxiliary",
		strategy?: { strategyId: string; maxCalls: number },
	): Promise<boolean> {
		if (!this.#managed) return true;
		this.#managedReady();
		try {
			return await this.#harness.commit(async (tx) => {
				const state = await tx.doc(RuntimeDoc);
				const field = kind === "primary" ? "primaryAttempts" : "auxiliaryAttempts";
				const limit =
					kind === "primary" ? state.limits.maxPrimaryAttempts : state.limits.maxAuxiliaryAttempts;
				if (exceedsSessionLimit(state.budget[field], limit)) return false;
				if (strategy) {
					const key = hash(strategy.strategyId),
						spent = state.strategyAttempts[key] ?? 0;
					if (strategy.maxCalls > 0 && spent >= strategy.maxCalls) return false;
					state.strategyAttempts[key] = spent + 1;
				}
				state.budget[field]++;
				return true;
			}, BACKGROUND_CONTEXT);
		} catch (error) {
			this.#failSession(error instanceof Error ? error : new Error(String(error)));
			throw error;
		}
	}
	get canReplace(): boolean {
		return !this.#managed;
	}

	markFailed(err: Error): void {
		if (this.#disposed) return;
		this.#feed.close();
		this.#contextSlots.clear();
		this.#failedReason = err.message;
		this.#activeRuns = 0;
		for (const fn of this.#failListeners) fn();
		this.#failListeners = [];
		this.#notify({ type: "failed", reason: err.message, sessionId: this.#sessionId });
	}

	get activeRunScope(): RunScopeToken | undefined {
		return this.#runScope;
	}

	async #initStream(): Promise<void> {
		this.#statusUnsubscribe?.();
		this.#liveObservation?.detach();
		this.#liveObservation = undefined;
		this.#assistantText.reset();
		const epoch = ++this.#statusEpoch;
		const id = this.#conversation.id;
		const current = () => !this.#disposed && epoch === this.#statusEpoch;
		if (this.#managed?.contextSources.length) {
			const profile = await this.#harness.snapshot(ComposedProfileDoc, id, BACKGROUND_CONTEXT);
			if (!current()) return;
			this.#selectedSkills = copy(profile?.saved?.values.skills);
		}
		// Receipts follow only stored commits; deferred progress never proves a durable write.
		const commits = this.#harness.observeCommits({
			advance: (publication) => {
				if (!current()) return;
				let changed = false;
				for (const change of publication.changes) {
					if (change.type === "entry" && change.value.conversationId === id) {
						changed = true;
						if (change.value.kind === "pi.assistant") {
							const model = change.value.model;
							const single =
								model?.length === 1 && model[0]?.role === "assistant" ? model[0].content : undefined;
							this.#assistantText.commit(change.value.byTaskId, String(change.value.id), single);
							for (const message of model ?? [])
								if (message.role === "assistant") this.#feed.message(message.content, true);
						}
						this.#feed.emit({ kind: "changed" });
					} else if (change.type === "submission" && change.value.conversationId === id) {
						if (
							change.value.type === "continue" &&
							change.value.status !== "placed" &&
							change.value.requestId?.startsWith("pakka.primary.")
						)
							this.#continuationGuards.delete(change.value.requestId.slice("pakka.primary.".length));
						this.#observeSubmission(change.value);
					} else if (
						change.type === "task" &&
						change.value.conversationId === id &&
						change.value.state.status === "terminal"
					) {
						const outcome = change.value.state.outcome;
						if (outcome.status === "faulted" || outcome.status === "orphaned") {
							const reason = outcome.status === "faulted" ? outcome.error.message : outcome.reason;
							const taskKey = String(change.value.id);
							const taskEffect = this.#taskExecutionEffects.get(taskKey);
							this.#taskExecutionEffects.delete(taskKey);
							const isKnownTaskKind =
								change.value.kind === ToolTask.definition.name ||
								change.value.kind === GenerationTask.definition.name;
							const hasUnconfirmedOrMutatingSideEffect =
								this.#unconfirmedExecutionEffects ||
								Boolean(taskEffect?.unconfirmed) ||
								(change.value.kind === ToolTask.definition.name && Boolean(taskEffect?.mutated)) ||
								!isKnownTaskKind;
							if (hasUnconfirmedOrMutatingSideEffect) {
								this.markFailed(new Error(reason));
							}
						}
					}
				}
				if (changed) this.#notify({ type: "changed" });
			},
			end: () => {},
		});
		this.#statusUnsubscribe = () => commits.detach();
		// Observe pi.live without hydrating a cold Conversation's transcript.
		let advanced = false;
		const live = await this.#harness.observeDoc(
			LiveDoc,
			id,
			{
				advance: (call) => {
					if (!current() || call.kind !== "value") return;
					advanced = true;
					this.#liveVersion++;
					const state = call.value;
					const generation = state.generation;
					const active = state.run;
					this.#assistantText.advance(
						!call.retired && active && generation?.message?.role === "assistant"
							? {
									task: active.taskId,
									turn: active.turns,
									attempt: generation.attempt,
									parts: generation.message.content,
								}
							: undefined,
					);
					if (state.generation?.message) this.#feed.message(state.generation.message.content, false);
					this.#feed.progress([...(state.tools ?? []), ...(state.nestedTools ?? [])]);
					this.#feed.emit({ kind: "changed" });
					this.#activeRuns = call.retired || call.value.run === undefined ? 0 : 1;
				},
				end: () => {},
			},
			BACKGROUND_CONTEXT,
		);
		if (!current()) {
			live?.detach();
			return;
		}
		this.#liveObservation = live;
		if (!advanced) this.#activeRuns = live?.value.run === undefined ? 0 : 1;
	}

	#observeSubmission(sub: Awaited<ReturnType<Submission["status"]>>): void {
		const meta = this.#submissions.get(sub.id);
		if (!meta) return;
		if (sub.status === "unanswered" && sub.entry === undefined && sub.reason === "aborted") {
			this.#queued.delete(meta.id);
			this.#submissions.delete(sub.id);
			this.#submissionByPakkaId.delete(meta.id);
			this.#notify({
				type: "released",
				id: meta.id,
				reason: "Durable confirmed withdrawal before placement",
			});
			return;
		}
		if (sub.entry !== undefined) {
			this.#queued.delete(meta.id);
			if (!this.#consumedSubmissions.has(meta.id)) {
				this.#consumedSubmissions.add(meta.id);
				this.#notify({ type: "consumed", id: meta.id });
			}
			if (!this.#committedSubmissions.has(meta.id)) {
				this.#committedSubmissions.add(meta.id);
				this.#notify({ type: "committed", id: meta.id, entryId: String(sub.entry) });
			}
		}
		if (sub.status === "unanswered" && sub.reason === "blocked" && !this.#blockedSubmissions.has(meta.id)) {
			this.#blockedSubmissions.add(meta.id);
			this.#notify({ type: "blocked", id: meta.id, reason: String(sub.detail ?? "Generation blocked") });
		}
	}

	journalStorage(): JournalStorage {
		return Object.freeze({
			identity: this.#sessionFile,
			address: (key: string) => this.#sessionFile + "#journal/" + key,
			read: (key: string) => copy(this.#journalCache.get(key)?.snapshot ?? { version: 0, records: [] }),
			transaction: (key: string, version: number) => this.#journalCache.get(key)?.transactions.get(version),
			receipt: (key: string, transactionId: string) => {
				const version = [...(this.#journalCache.get(key)?.transactions ?? [])].find(
					([, id]) => id === transactionId,
				)?.[0];
				return version === undefined
					? undefined
					: copy({
							status: "committed" as const,
							version,
							transactionId,
							journalPath: this.#sessionFile + "#journal/" + key,
						});
			},
			work: (key: string) => copy([...this.#workCache.values()].filter((work) => work.namespace === key)),
			commit: (mutations: readonly JournalMutation[], check: () => void) =>
				this.#commitJournals(mutations, check),
		});
	}
	#refreshJournals(force = false): Promise<void> {
		const operation = this.#journalRefresh.then(() =>
			force ? this.#reloadJournalsFromStorage() : this.#loadJournals(),
		);
		this.#journalRefresh = operation.then(
			() => {},
			() => {},
		);
		return operation;
	}
	async #snapshotDocument<T>(storage: Storage, kind: string, key?: string): Promise<T | undefined> {
		const record = await storage.findDocument(
			{ scope: { kind: "session" }, kind, ...(key === undefined ? {} : { key }) },
			"current",
			BACKGROUND_CONTEXT,
		);
		if (!record) return undefined;
		const document = await storage.document(record.id, "current", BACKGROUND_CONTEXT);
		if (!document) throw new Error("Persisted document incarnation disappeared");
		return storedJson<T>(document.value);
	}
	async #reloadJournalsFromStorage(): Promise<void> {
		// Hold the public mutation line without staging writes. The independent
		// SQLite backup does not re-enter Session reads or its document cache.
		await this.#harness.commit(async () => {
			const dir = await mkdtemp(join(tmpdir(), "pakka-journal-reload-"));
			let reader: DatabaseSync | undefined;
			let storage: Storage | undefined;
			try {
				reader = new DatabaseSync(toNamespacedPath(this.#sessionFile), { readOnly: true });
				const file = toNamespacedPath(join(dir, "snapshot.sqlite"));
				await backup(reader, file);
				reader.close();
				reader = undefined;
				storage = await openNodeSqliteStorage(file);
				await this.#loadJournals(true, storage);
			} finally {
				reader?.close();
				if (storage) await storage.close(BACKGROUND_CONTEXT);
				await rm(dir, { recursive: true, force: true });
			}
		}, BACKGROUND_CONTEXT);
	}
	async #loadJournals(force = false, storage?: Storage): Promise<void> {
		const index = storage
			? await this.#snapshotDocument<{ heads: Record<string, JournalHead> }>(
					storage,
					"pakka.strategy-journals",
				)
			: await this.#harness.snapshot(JournalIndexDoc, BACKGROUND_CONTEXT);
		for (const [key, head] of Object.entries(index?.heads ?? {})) {
			const known = this.#journalCache.get(key);
			if (!Number.isSafeInteger(head.version) || head.version < (known?.snapshot.version ?? 0))
				throw new JournalIntegrityError("Invalid/regressed native journal head");
			if (!force && known && head.version === known.snapshot.version) {
				if (head.checksum !== known.checksum)
					throw new JournalIntegrityError("Native journal head integrity failure");
				continue;
			}
			const records = force ? [] : [...(known?.snapshot.records ?? [])],
				transactions = new Map(force ? undefined : known?.transactions);
			let checksum = force ? "" : (known?.checksum ?? "");
			for (
				let version = (force ? 0 : (known?.snapshot.version ?? 0)) + 1;
				version <= head.version;
				version++
			) {
				const batch = storage
					? await this.#snapshotDocument<JournalBatch>(storage, "pakka.strategy-batch", key + "." + version)
					: await this.#harness.snapshot(JournalBatchDoc, key + "." + version, BACKGROUND_CONTEXT);
				if (
					!batch ||
					batch.key !== key ||
					batch.version !== version ||
					batch.previous !== checksum ||
					!batch.transactionId ||
					!batch.records.length
				)
					throw new JournalIntegrityError("Missing/invalid native journal batch");
				const { checksum: digest, ...payload } = batch;
				if (hash(payload) !== digest)
					throw new JournalIntegrityError("Native journal batch integrity failure");
				records.push(...storedJson<JsonValue[]>(batch.records));
				transactions.set(version, batch.transactionId);
				checksum = digest;
			}
			if (checksum !== head.checksum)
				throw new JournalIntegrityError("Native journal head integrity failure");
			this.#journalCache.set(key, {
				checksum,
				transactions,
				snapshot: copy({ version: head.version, records }),
			});
		}
		for (const key of this.#journalCache.keys())
			if (!index?.heads[key]) throw new JournalIntegrityError("Native journal head disappeared");
		await this.#loadSourceWork(storage);
	}
	async #loadSourceWork(storage?: Storage): Promise<void> {
		const index = storage
			? await this.#snapshotDocument<{ active: Record<string, string[]> }>(storage, "pakka.source-work-index")
			: await this.#harness.snapshot(SourceWorkIndexDoc, BACKGROUND_CONTEXT);
		const works = new Map<string, StoredSourceWork>();
		for (const [namespace, ids] of Object.entries(index?.active ?? {})) {
			if (!/^[0-9a-f]{64}$/.test(namespace) || !Array.isArray(ids) || new Set(ids).size !== ids.length)
				throw new JournalIntegrityError("Invalid source-work index");
			for (const id of ids) {
				const address = namespace + "." + id;
				const document = storage
					? await this.#snapshotDocument<{ state: JsonRepresentation<StoredSourceWork> | null }>(
							storage,
							"pakka.source-work",
							address,
						)
					: await this.#harness.snapshot(SourceWorkDoc, address, BACKGROUND_CONTEXT);
				const work = document?.state && storedJson<StoredSourceWork>(document.state);
				if (
					!work ||
					work.jobId !== id ||
					work.namespace !== namespace ||
					!work.sources.length ||
					!Number.isSafeInteger(work.maxCalls) ||
					work.maxCalls < 1 ||
					new Set(work.attemptIds).size !== work.attemptIds.length ||
					work.attemptIds.length > work.maxCalls ||
					(work.result && hash(work.result) !== work.resultDigest)
				)
					throw new JournalIntegrityError("Missing/invalid source work");
				const proof = this.#journalCache
					.get(namespace)
					?.snapshot.records.find(
						(row) =>
							row &&
							typeof row === "object" &&
							!Array.isArray(row) &&
							"kind" in row &&
							row.kind === "workplan" &&
							"jobId" in row &&
							row.jobId === id,
					);
				if (
					!proof ||
					typeof proof !== "object" ||
					Array.isArray(proof) ||
					!("planHash" in proof) ||
					proof.planHash !== hash(sourceWorkPlan(work))
				)
					throw new Error("Source-work plan integrity failure");
				works.set(address, copy(work));
			}
		}
		this.#workCache = works;
	}
	async #updateSourceWork(tx: Tx, namespace: string, mutation: SourceWorkMutation): Promise<void> {
		const jobId = mutation.type === "plan" ? mutation.work.jobId : mutation.jobId;
		if (!/^[A-Za-z0-9_-]{1,128}$/.test(jobId)) throw new MutationDenied("Invalid source-work identity");
		const document = await tx.doc(SourceWorkDoc, namespace + "." + jobId, null);
		const index = await tx.doc(SourceWorkIndexDoc);
		let state = document.state && storedJson<StoredSourceWork>(document.state);
		if (mutation.type === "plan") {
			const proposed = { ...mutation.work, namespace };
			if (state && hash(state) !== hash(proposed))
				throw new MutationDenied("Source-work plan identity already exists");
			state = proposed;
		} else {
			if (!state) throw new MutationDenied("Source work is not prepared");
			if (state.stage === "adopted") throw new MutationDenied("Source work is already adopted");
			switch (mutation.type) {
				case "reserve":
					if (
						state.pendingAttempt ||
						state.stage === "quarantined" ||
						state.attemptIds.length >= state.maxCalls ||
						state.attemptIds.includes(mutation.attemptId) ||
						(state.mode && state.mode !== mutation.mode)
					)
						throw new MutationDenied("Source-work attempt cannot be reserved");
					state = {
						...state,
						stage: "reserved",
						pendingAttempt: mutation.attemptId,
						attemptIds: [...state.attemptIds, mutation.attemptId],
						requestHash: mutation.requestHash,
						mode: mutation.mode,
						result: null,
						resultDigest: null,
						sealed: false,
						checkpoint: null,
						retryAtMs: null,
						adoption: null,
					};
					break;
				case "result":
					if (state.pendingAttempt !== mutation.result.attemptId)
						throw new MutationDenied("Source-work result has no exact pending attempt");
					state = {
						...state,
						stage: state.requireArtifactReceipt ? "resultStored" : "completed",
						pendingAttempt: null,
						result: copy(mutation.result),
						resultDigest: hash(mutation.result),
						sealed: mutation.sealed,
					};
					break;
				case "seal":
					if (state.pendingAttempt || !state.attemptIds.includes(mutation.result.attemptId))
						throw new MutationDenied("Source-work sealed result lacks attempt confirmation");
					state = {
						...state,
						result: copy(mutation.result),
						resultDigest: hash(mutation.result),
						sealed: true,
					};
					break;
				case "adopt":
					if (state.pendingAttempt || !state.result || !state.sealed)
						throw new MutationDenied("Source work lacks a sealed result for adoption");
					state = {
						...state,
						stage: mutation.checkpoint?.stage === "ready" ? "ready" : "adopted",
						checkpoint: mutation.checkpoint?.state ?? null,
						retryAtMs: mutation.checkpoint?.retryAtMs ?? null,
						adoption: { transactionId: mutation.transactionId, artifactVersion: mutation.artifactVersion },
					};
					break;
				case "quarantine":
					state = { ...state, stage: "quarantined" };
					break;
				default:
					throw new MutationDenied("Unknown source-work mutation");
			}
		}
		document.state = storedJson<JsonRepresentation<StoredSourceWork>>(state);
		const active = (index.active[namespace] ?? []).filter((id) => id !== jobId);
		if (!["completed", "adopted"].includes(state.stage)) active.push(jobId);
		index.active[namespace] = active;
	}
	async #commitJournals(mutations: readonly JournalMutation[], check: () => void): Promise<ArtifactReceipt> {
		if (!mutations.length || new Set(mutations.map((row) => row.key)).size !== mutations.length)
			throw new Error("Invalid native journal transaction");
		for (const row of mutations) {
			if (
				!/^[0-9a-f]{64}$/.test(row.key) ||
				!Number.isSafeInteger(row.expectedVersion) ||
				row.expectedVersion < 0 ||
				!row.records.length ||
				!row.transactionId
			)
				throw new Error("Invalid native journal mutation");
			json(row.records);
		}
		try {
			const versions = await this.#persist(async (tx) => {
				checkAuthority(check);
				const index = await tx.doc(JournalIndexDoc);
				const proof = mutations[0]!.primary;
				if (proof) {
					const work = (await tx.doc(PrimaryWorkDoc, proof.workId, null)).value;
					const attempt = work?.attempts.at(-1);
					if (
						!attempt ||
						attempt.attemptId !== proof.attemptId ||
						attempt.fingerprint !== proof.fingerprint ||
						attempt.status !== "preparing" ||
						!attempt.reserved
					)
						throw new MutationDenied("Invalid adoption claim");
					attempt.adoptionId = mutations[0]!.transactionId;
					attempt.artifactVersion = mutations[0]!.expectedVersion + 1;
				}
				const receipts = [];
				for (const row of mutations) {
					const receipt = await tx.doc(JournalReceiptDoc, row.key + "." + row.transactionId, null);
					const fingerprint = hash({
						key: row.key,
						expectedVersion: row.expectedVersion,
						records: row.records,
					});
					if (receipt.version > 0 && receipt.fingerprint !== fingerprint)
						throw new MutationDenied("Transaction identity reused for different records/version");
					receipts.push({ receipt, fingerprint });
				}
				if (receipts.some(({ receipt }) => receipt.version > 0)) {
					if (proof) throw new MutationDenied("Projection transaction already claimed");
					if (!receipts.every(({ receipt }) => receipt.version > 0))
						throw new MutationDenied("Transaction identity has a different companion set");
					return receipts.map(({ receipt }) => receipt.version);
				}
				for (const row of mutations)
					if ((index.heads[row.key]?.version ?? 0) !== row.expectedVersion)
						throw new JournalConflict(index.heads[row.key]?.version ?? 0);
				for (const [i, row] of mutations.entries()) {
					const version = row.expectedVersion + 1;
					const payload = {
						key: row.key,
						version,
						transactionId: row.transactionId,
						previous: index.heads[row.key]?.checksum ?? "",
						records: storedJson<JsonValue[]>(row.records),
					};
					const batch = await tx.doc(JournalBatchDoc, row.key + "." + version, null);
					if (batch.version !== 0) throw new MutationDenied("Native journal address already occupied");
					Object.assign(batch, payload, { checksum: hash(payload) });
					index.heads[row.key] = { version, checksum: hash(payload) };
					const directHead = await tx.doc(JournalHeadDoc, row.key, null);
					Object.assign(directHead, index.heads[row.key]);
					Object.assign(receipts[i]!.receipt, { version, fingerprint: receipts[i]!.fingerprint });
					for (const mutation of row.work ?? []) await this.#updateSourceWork(tx, row.key, mutation);
				}
				checkAuthority(check);
				return mutations.map((row) => row.expectedVersion + 1);
			});
			await this.#refreshJournals();
			const first = mutations[0]!,
				version = versions[0]!;
			if (this.#journalCache.get(first.key)?.transactions.get(version) !== first.transactionId)
				throw new Error("Native journal receipt missing");
			return copy({
				status: "committed",
				version,
				transactionId: first.transactionId,
				journalPath: this.#sessionFile + "#journal/" + first.key,
			});
		} catch (error) {
			if (error instanceof JournalConflict) {
				await this.#refreshJournals();
				return copy({ status: "conflict", version: error.version });
			}
			if (error instanceof MutationDenied) throw error;
			this.#failSession(error instanceof Error ? error : new Error(String(error)));
			return copy({
				status: "unknown",
				reason: "Native journal commit unknown: " + String(error),
				transactionId: mutations[0]!.transactionId,
				journalPath: this.#sessionFile + "#journal/" + mutations[0]!.key,
			});
		}
	}

	refreshCache(execution = false): Promise<void> {
		const operation = this.#cacheRefresh.then(() =>
			this.#refreshCacheOnce(execution || !this.#lazyObservation),
		);
		this.#cacheRefresh = operation.then(
			() => {},
			() => {},
		);
		return operation;
	}
	async #refreshCacheOnce(execution: boolean): Promise<void> {
		if (this.#failedReason) return;
		try {
			const conversation = this.#conversation;
			await this.#refreshJournals();
			if (!execution) {
				const provider = await this.#harness.snapshot(ProviderDoc, conversation.id, BACKGROUND_CONTEXT);
				if (conversation === this.#conversation) this.#providerSessionId = provider?.sessionId;
				return;
			}
			const ctx = await conversation.context(BACKGROUND_CONTEXT);
			const provider = await this.#harness.snapshot(ProviderDoc, conversation.id, BACKGROUND_CONTEXT);
			const conversationId = String(conversation.id),
				last = this.#allEntries.at(-1),
				plan = planHistoryScan({
					conversationId,
					cachedConversationId: this.#historyConversationId,
					...(last ? { lastEntryId: Number(last.id) } : {}),
				});
			let cursor: Cursor | undefined;
			const additions: EntryRecord[] = [];
			do {
				const page = await conversation.entries(
					{
						order: "ascending",
						...(plan.minEntryId === undefined ? {} : { minEntryId: plan.minEntryId as EntryId }),
					},
					plan.pageSize,
					cursor,
					BACKGROUND_CONTEXT,
				);
				additions.push(...page.items);
				cursor = page.next;
			} while (cursor !== undefined);
			if (conversation !== this.#conversation) return;
			this.#providerSessionId = provider?.sessionId;
			this.#activeEntries = [...ctx.entries];
			this.#contributions = [...ctx.contributions];
			this.#contextMessages = [...ctx.messages];
			if (plan.reset) this.#allEntries = additions;
			else this.#allEntries.push(...additions);
			this.#historyConversationId = conversationId;
			this.#executionCacheLoaded = true;
			this.#cacheStale = false;
		} catch (e) {
			this.#cacheStale = true;
			if (isClassifiedTransientReadError(e)) return;
			const reason = e instanceof Error ? e.message : String(e);
			this.markFailed(new Error(reason));
		}
	}

	get busy(): boolean {
		return (
			this.#run !== undefined || this.#activeRuns > 0 || (!!this.#managed && this.#forkPromise !== undefined)
		);
	}

	get canQueue(): boolean {
		return this.#activeRuns > 0;
	}

	snapshot() {
		return {
			sessionId: this.#sessionId,
			durableSessionId: this.#sessionId,
			conversationId: String(this.#conversation.id),
			providerSessionId: this.#providerSessionId,
			sessionFile: this.#sessionFile,
			historyLoaded: this.#executionCacheLoaded,
			leafId:
				this.#executionCacheLoaded && this.#activeEntries.length > 0
					? String(this.#activeEntries.at(-1)!.id)
					: null,
			entries: this.#allEntries.map((e) => ({
				id: String(e.id),
				type: e.kind,
				...(e.model && e.model.length > 0
					? { role: e.model[0].role, text: messageText(e.model[0]) }
					: e.data && (e.data as Record<string, unknown>).text
						? { text: String((e.data as Record<string, unknown>).text) }
						: {}),
			})),
			context: this.#contextMessages.map((m) => ({
				role: m.role,
				text: messageText(m),
			})),
			autoCompaction: false,
		};
	}

	#modelState() {
		return this.#managed?.modelState ?? this.#localModelState;
	}

	#modelCatalogReadiness(): ModelCatalogReadiness {
		if (this.#options.modelCatalogReadiness) {
			try {
				const state = this.#options.modelCatalogReadiness();
				if (state === "preparing" || state === "ready" || state === "unavailable") return state;
				return "unavailable";
			} catch {
				return "unavailable";
			}
		}
		if (!this.#options.prepareModels) return "ready";
		const state = this.#modelState();
		if (!state.prepared) return "preparing";
		return state.loadFailed ? "unavailable" : "ready";
	}

	async #prepareModels(): Promise<"ready" | "unavailable"> {
		const state = this.#modelState();
		if (!this.#options.prepareModels) {
			return this.#modelCatalogReadiness() === "unavailable" ? "unavailable" : "ready";
		}
		try {
			const outcome = await this.#options.prepareModels();
			state.prepared = true;
			if (outcome === "unavailable") {
				state.loadFailed = true;
				return "unavailable";
			}
			if (outcome === "ready") {
				state.loadFailed = false;
				return "ready";
			}
			const probed = this.#options.modelCatalogReadiness ? this.#modelCatalogReadiness() : "ready";
			state.loadFailed = probed === "unavailable";
			return state.loadFailed ? "unavailable" : "ready";
		} catch {
			state.prepared = true;
			state.loadFailed = true;
			return "unavailable";
		}
	}

	#approvedModel(selection: string): boolean {
		if (this.#modelCatalogReadiness() !== "ready") return false;
		if (!this.#options.models)
			return [...this.#managedReady().profiles.values()].some((profile) => profile.model === selection);
		try {
			const ref = modelReference(this.#options, selection);
			return !!ref && !!primaryModels(this.#options, this.#rawModels).getModel(ref.provider, ref.modelId);
		} catch {
			return false;
		}
	}

	#approvedThinking(selection: string, value: unknown): boolean {
		try {
			const ref = modelReference(this.#options, selection);
			const model = ref
				? primaryModels(this.#options, this.#rawModels).getModel(ref.provider, ref.modelId)
				: undefined;
			return model ? getSupportedThinkingLevels(model).some((level) => level === value) : value === "off";
		} catch {
			return false;
		}
	}

	#primaryModelDTO(): ModelDTO {
		const ref = modelReference(this.#options);
		const model = ref
			? primaryModels(this.#options, this.#rawModels).getModel(ref.provider, ref.modelId)
			: undefined;
		const key = this.#options.models ? this.#options.model : "main";
		if (model) return modelDTO(model, key, true);
		return {
			key,
			model: this.#options.model,
			name: this.#options.model,
			reasoning: false,
			contextWindow: 0,
			maxOutputTokens: 0,
			available: false,
		};
	}

	#frameUsage(): UsageDTO {
		const total: { -readonly [K in keyof UsageDTO]: UsageDTO[K] } = {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 0,
			cost: 0,
		};
		for (const entry of this.#activeEntries) {
			if (entry.model) {
				for (const m of entry.model) {
					if (m.role === "assistant" && (m as AssistantMessage).usage) {
						const u = usageDTO((m as AssistantMessage).usage);
						for (const k of ["input", "output", "cacheRead", "cacheWrite", "totalTokens"] as const)
							total[k] += u[k];
						total.cost = total.cost === null || u.cost === null ? null : total.cost + u.cost;
					}
				}
			}
		}

		return total;
	}

	#projection(): ContextFrame["projection"] {
		// Public ContextView.messages orders the effective contributions (including tool results).
		// Preserve the positions of empty barriers, and never reorder the archive itself.
		const positions = new Map(this.#contextMessages.map((message, index) => [message, index]));
		const edits = new Map(
			this.#allEntries.flatMap((entry) =>
				(entry.edits ?? []).map((edit) => [edit.target, entry.id] as const),
			),
		);
		const rows = this.#activeEntries.map((entry, index) => {
			const messages = this.#contributions[index] ?? [];
			const system = entry.kind === "pi.system" || messages.some((message) => message.role === "system");
			const boundary = ["pi.reset", "pi.compaction", "compaction", "branch_summary"].includes(entry.kind)
				? ("host-summary" as const)
				: system
					? ("system" as const)
					: null;
			const edit = edits.get(entry.id);
			const position = positions.get(messages[0]!) ?? -1;
			return {
				position,
				row: {
					sourceEntryId: String(entry.id),
					messages: clean<MessageDTO[]>([...messages]),
					boundary,
					...(entry.kind === "pi.system" &&
					edit === undefined &&
					position > 0 &&
					messages.length &&
					messages.every((m) => m.role === "system")
						? { systemDelta: true }
						: {}),
					excluded: (messages as unknown as readonly MessageDTO[]).some(
						(m) => m.role === "bashExecution" && m.excludeFromContext === true,
					),
					fingerprint: hash(edit === undefined ? [entry, messages] : [entry, messages, edit]),
				},
			};
		});
		const ordered = rows.filter((r) => r.position >= 0).sort((a, b) => a.position - b.position);
		let next = 0;
		return rows.map((r) => (r.position < 0 ? r : ordered[next++]!).row);
	}

	frame(): AdapterFrame {
		if (this.#lazyObservation && !this.#executionCacheLoaded)
			throw new MutationDenied("Cold execution frame is not loaded; prepareExecution is required");

		return copy({
			sessionId: this.#sessionId,
			durableSessionId: this.#sessionId,
			conversationId: String(this.#conversation.id),
			providerSessionId: this.#providerSessionId,
			cwd: this.#options.cwd,
			leafId: this.#activeEntries.length > 0 ? String(this.#activeEntries.at(-1)!.id) : null,
			entries: this.#allEntries.map((entry, index) => ({
				id: String(entry.id),
				parentId: index > 0 ? String(this.#allEntries[index - 1]!.id) : null,
				type: entry.kind,
				raw: clean<ContextFrame["entries"][number]["raw"]>(entry),
			})),
			activeEntryIds: this.#activeEntries.map((e) => String(e.id)),
			projection: this.#projection(),
			model: this.#primaryModelDTO(),
			usage: this.#frameUsage(),
		});
	}

	#configuredModels(): Models | undefined {
		const source = this.#options.inference?.configured?.models;
		return typeof source === "function" ? source() : source;
	}
	#inferenceModel(
		key: string,
		admitted?: (registry: Models, owner: Provider, generation?: string) => boolean,
	): AuxiliaryModel | undefined {
		const fixed = this.#inferenceModels.get(key);
		if (fixed) return fixed;
		const registry = this.#configuredModels();
		if (!registry) return undefined;
		const reference = modelReference({ ...this.#options, models: registry }, key);
		if (!reference) return undefined;
		const { provider, modelId } = reference;
		const owner = registry.getProvider(provider);
		const selected = registry.getModel(provider, modelId);
		if (!owner || !selected || modelKey(selected) !== key) return undefined;

		// models.json overlays can materialize a fresh model on every lookup. Bind the
		// executing registry/provider, and detach the full definition (including compat
		// and headers) so an in-place edit cannot change both sides of the comparison.
		const snapshot = structuredClone(selected);
		const revision = this.#options.configuredInferenceRevision;
		const generation = revision?.(provider);
		let invalidated = admitted !== undefined && !admitted(registry, owner, generation);
		const checkAccess = (actual?: Model<Api>) => {
			try {
				if (
					!invalidated &&
					this.#modelCatalogReadiness() === "ready" &&
					this.#configuredModels() === registry &&
					registry.getProvider(provider) === owner &&
					isDeepStrictEqual(registry.getModel(provider, modelId), snapshot) &&
					(!revision ||
						(typeof generation === "string" && generation.length > 0 && revision(provider) === generation)) &&
					(!actual ||
						(actual.provider === provider &&
							actual.id === modelId &&
							actual.api === snapshot.api &&
							actual.baseUrl === snapshot.baseUrl))
				)
					return;
			} catch {
				// A source failure can contain credentials. Never persist it in a repair prompt.
			}
			invalidated = true;
			throw new Error("Configured inference model changed before request");
		};
		return { model: structuredClone(snapshot), registry, checkAccess };
	}

	captureInference(): (key: string) => InferenceTarget | undefined {
		// The job has not picked a key yet. Retain only provider identities and access
		// generations across planning, not a copy of every model in a large catalog.
		let source: Models | undefined;
		const generations = new Map<Provider, string | undefined>();
		try {
			source = this.#configuredModels();
			for (const owner of source?.getProviders() ?? [])
				generations.set(owner, this.#options.configuredInferenceRevision?.(owner.id));
		} catch {
			// Artifact-only jobs and fixed models remain usable.
			source = undefined;
		}
		return (key) => {
			const definition = this.#inferenceModel(
				key,
				(registry, owner, generation) =>
					source === registry && generations.has(owner) && generations.get(owner) === generation,
			);
			if (!definition) return undefined;
			return {
				maxOutputTokens: definition.model.maxTokens,
				infer: (...args) => this.#infer(definition, ...args),
				converse: (...args) => this.#converse(definition, ...args),
			};
		};
	}
	models(): readonly ModelDTO[] {
		return copy([
			...(this.#configuredModels()?.getModels() ?? []).map((model) =>
				modelDTO(model, `${encodeURIComponent(model.provider)}/${model.id}`, true),
			),
			...[...this.#inferenceModels].map(([key, { model }]) => ({
				key,
				model: model.id,
				name: model.name,
				reasoning: model.reasoning,
				contextWindow: model.contextWindow,
				maxOutputTokens: model.maxTokens,
				available: true,
			})),
		]);
	}

	checkCompresser(jobId?: string): void {
		const facade = this.#options.inference?.compresserSession;
		const native = facade && nativeCompresserSessions.get(facade);
		if (!native) throw new Error("An explicit host-owned Compresser Session is required");
		native.check(jobId);
	}
	async recoverConverse(
		source: GovernedConversation["source"],
		request: InferenceRequest,
	): Promise<InferenceResult> {
		this.checkCompresser(source.jobId);
		const native = nativeCompresserSessions.get(this.#options.inference!.compresserSession!)!;
		return native.recover(source, request);
	}

	async #converse(
		definition: AuxiliaryModel,
		input: Omit<GovernedConversation, "reserve">,
		strategy: { strategyId: string; maxCalls: number },
	): Promise<InferenceResult> {
		this.checkCompresser(input.source.jobId);
		input.check();
		const readiness = await this.#prepareModels();
		input.check();
		try {
			if (definition.registry && readiness !== "ready") throw new Error("Configured models unavailable");
			definition.checkAccess?.();
		} catch {
			// Settle the source plan even when no child can be started. Leaving it planned
			// would let recovery retry the same material against a replacement endpoint.
			const attempt = await input.begin();
			return input.complete(attempt, {
				status: "failed",
				modelKey: input.request.modelKey,
				reason: "Configured inference unavailable",
				usageStatus: "unknown",
			});
		}
		const native = nativeCompresserSessions.get(this.#options.inference!.compresserSession!)!;
		return native.run({ ...input, reserve: () => this.#reserveAttempt("auxiliary", strategy) }, definition);
	}

	async #infer(
		definition: AuxiliaryModel,
		request: InferenceRequest,
		cap: number,
		signal: AbortSignal,
		timeoutMs: number,
		check: () => void,
		strategy: { strategyId: string; maxCalls: number },
	): Promise<Omit<InferenceResult, "attemptId">> {
		const readiness = await this.#prepareModels();
		check();
		if (definition.registry && readiness !== "ready") throw new Error("Configured models unavailable");
		definition.checkAccess?.();
		if (!(await this.#reserveAttempt("auxiliary", strategy)))
			throw new Error("Session auxiliary attempt budget exhausted");
		definition.checkAccess?.();
		check();
		const model = { ...definition.model, maxTokens: Math.min(cap, definition.model.maxTokens) };
		const outputTool = request.outputTool
			? { ...request.outputTool, parameters: request.outputTool.parameters as Schema }
			: undefined;
		const response = (definition.registry ?? this.#rawModels).streamSimple(
			model,
			{
				systemPrompt: request.systemPrompt ?? "",
				messages: [{ role: "user", content: request.prompt, timestamp: Date.now() }],
				...(outputTool ? { tools: [outputTool] } : {}),
			},
			{
				apiKey: definition.apiKey,
				headers: definition.headers,
				maxTokens: model.maxTokens,
				reasoning: request.thinkingLevel === "off" ? undefined : request.thinkingLevel,
				signal,
				timeoutMs,
				maxRetries: 0,
				sessionId: "pakka-aux-" + randomUUID(),
				onPayload: (_payload, actual) => {
					signal.throwIfAborted();
					definition.checkAccess?.(actual);
					check();
					return undefined;
				},
			},
		);
		// Pi repairs partial JSON for interactive tool streaming. Output submissions
		// need the complete public delta bytes as well as schema-valid final DTOs.
		let argumentJson = "",
			argumentBytes = 0;
		if (outputTool) {
			for await (const event of response) {
				if (event.type !== "toolcall_delta") continue;
				argumentBytes += Buffer.byteLength(event.delta, "utf8");
				if (argumentBytes <= 262144) argumentJson += event.delta;
			}
		}
		const answer = await response.result();
		let failure =
			answer.stopReason !== "stop" ? "Auxiliary output incomplete: " + answer.stopReason : undefined;
		let toolCall: InferenceResult["toolCall"];
		if (outputTool) {
			try {
				const calls = answer.content.filter((part) => part.type === "toolCall");
				if (
					answer.stopReason !== "toolUse" ||
					calls.length !== 1 ||
					!calls[0].id ||
					calls[0].name !== outputTool.name
				)
					throw new Error("Expected one complete declared output tool call");
				const call = calls[0];
				if (argumentBytes > 262144 || !isDeepStrictEqual(JSON.parse(argumentJson), call.arguments))
					throw new Error("Output tool arguments are incomplete or normalized");
				json(call.arguments);
				if (Buffer.byteLength(JSON.stringify(call.arguments), "utf8") > 262144)
					throw new Error("Output tool arguments exceed byte limit");
				const validated: unknown = validateToolCall([outputTool], structuredClone(call));
				if (!isDeepStrictEqual(validated, call.arguments))
					throw new Error("Output tool arguments require coercion");
				toolCall = { id: call.id, name: call.name, arguments: structuredClone(call.arguments) as JsonObject };
				failure = undefined;
			} catch {
				failure = "Invalid or incomplete auxiliary output tool call";
			}
		}
		const known = [
			answer.usage.input,
			answer.usage.output,
			answer.usage.cacheRead,
			answer.usage.cacheWrite,
			answer.usage.totalTokens,
		].some((n) => Number.isFinite(n) && n > 0);
		return copy({
			status: failure ? "failed" : "completed",
			modelKey: request.modelKey,
			...(failure ? { reason: failure } : toolCall ? { toolCall } : { text: messageText(answer) }),
			usageStatus: known ? "known" : "unknown",
			usage: known ? usageDTO(answer.usage) : undefined,
		});
	}

	start(id: string, text: string, canStart: () => boolean): void {
		if (this.busy) throw new Error("busy");
		this.#primary = id;
		this.#runScope = this.#control.runScope();

		let submitted = false;
		const runPromise = (async () => {
			if (this.#forkPromise) await this.#forkPromise;
			const readiness = await this.#prepareModels();
			if (readiness !== "ready") {
				this.#notify({ type: "released", id, reason: "Model catalog is unavailable" });
				return;
			}
			if (!canStart()) {
				this.#notify({ type: "released", id, reason: "Start invalidated by lifecycle transition" });
				return;
			}
			submitted = true;
			const to = this.#conversation.id;
			const submission = await this.#conversation.commit(async (tx) => {
				const admitted = await this.#conversation.admit(tx, {
					type: "input",
					requestId: "pakka.direct." + randomUUID() + "." + id,
					content: text,
					whenBusy: "reject",
				});
				const live = await tx.doc(LiveDoc, to);
				if (live.run?.first && live.run.inputs[0] === admitted)
					await registerPrimary(tx, to, admitted, id, live.run.first);
				return admitted;
			}, BACKGROUND_CONTEXT);
			const sub = await this.#harness.submission(submission, BACKGROUND_CONTEXT);
			if (!sub) throw Error("Missing admitted submission");
			this.#submissions.set(sub.id, { id, kind: "prompt" });
			this.#submissionByPakkaId.set(id, sub.id);

			const initialStatus = await sub.status(BACKGROUND_CONTEXT);
			if (initialStatus.status === "placed" && initialStatus.entry !== undefined) {
				if (!this.#consumedSubmissions.has(id)) {
					this.#consumedSubmissions.add(id);
					this.#notify({ type: "consumed", id });
				}
				if (!this.#committedSubmissions.has(id)) {
					this.#committedSubmissions.add(id);
					this.#notify({ type: "committed", id, entryId: String(initialStatus.entry) });
				}
			}

			let settled: Awaited<ReturnType<Submission["wait"]>>;
			try {
				settled = await sub.wait(BACKGROUND_CONTEXT);
			} catch (error) {
				this.markFailed(error instanceof Error ? error : new Error(String(error)));
				return;
			}

			this.#observeSubmission(settled);
			if (this.#failedReason) {
				return;
			}

			if (settled.status === "unanswered") {
				if (settled.reason === "blocked") return;
				if (
					settled.reason === "model_error" ||
					settled.reason === "no_model" ||
					((settled.reason === "faulted" || settled.reason === "orphaned") &&
						!this.#unconfirmedExecutionEffects)
				) {
					const reasonStr =
						typeof settled.detail === "string"
							? settled.detail
							: settled.detail
								? JSON.stringify(settled.detail)
								: settled.reason === "faulted" || settled.reason === "orphaned"
									? `Run ended ${settled.reason}`
									: "Provider failed";
					this.#notify({ type: "generation_error", id, reason: reasonStr });
				} else {
					this.#notify({
						type: "unknown",
						id,
						reason: "Prompt did not produce a verifiable entry",
					});
				}
			}
		})();

		this.#run = runPromise
			.then(
				async () => {
					await this.refreshCache();
				},
				async (error) => {
					await this.refreshCache();
					const reason = error instanceof Error ? error.message : String(error);
					if (!submitted) {
						this.#notify({ type: "released", id, reason });
						return;
					}
					this.markFailed(error instanceof Error ? error : new Error(reason));
				},
			)
			.finally(() => {
				if (this.#primary === id) {
					this.#primary = undefined;
					this.#runScope = undefined;
				}
				this.#run = undefined;
			});
	}

	enqueue(id: string, text: string, kind: "steer" | "followUp"): void {
		const entry = { text, kind, sub: undefined as Submission | undefined, cancelled: false };
		this.#queued.set(id, entry);
		const operation = (async () => {
			let submitted = false;
			try {
				if (this.#forkPromise) await this.#forkPromise;
				if (entry.cancelled) {
					this.#queued.delete(id);
					this.#notify({ type: "released", id, reason: "Cancelled before persistence" });
					return;
				}
				const readiness = await this.#prepareModels();
				if (readiness !== "ready") {
					this.#queued.delete(id);
					this.#notify({ type: "released", id, reason: "Model catalog is unavailable" });
					return;
				}
				if (entry.cancelled) {
					this.#queued.delete(id);
					this.#notify({ type: "released", id, reason: "Cancelled before persistence" });
					return;
				}
				submitted = true;
				const sub = await this.#conversation.submit(
					{
						type: "input",
						requestId: "pakka.direct." + randomUUID() + "." + id,
						content: text,
						whenBusy: kind,
					},
					BACKGROUND_CONTEXT,
				);
				entry.sub = sub;
				this.#submissions.set(sub.id, { id, kind });
				this.#submissionByPakkaId.set(id, sub.id);
				if (entry.cancelled) await this.#withdraw(id, sub);
				else this.#observeSubmission(await sub.status(BACKGROUND_CONTEXT));
			} catch (e) {
				const err = e instanceof Error ? e : new Error(String(e));
				if (!submitted) {
					this.#queued.delete(id);
					this.#notify({ type: "released", id, reason: err.message });
					return;
				}
				this.#notify({ type: "unknown", id, reason: "Queued input persistence could not be confirmed" });
				this.#failSession(err);
			}
		})();
		this.#trackQueue(operation);
	}

	#trackQueue(operation: Promise<void>): void {
		this.#pendingQueue.add(operation);
		void operation.finally(() => this.#pendingQueue.delete(operation));
	}
	async #withdraw(id: string, sub: Submission): Promise<void> {
		try {
			await this.#harness.abortSubmission(sub.id, BACKGROUND_CONTEXT, this.#conversation.id);
			// A placed input remains committed even when abort was requested.
			this.#observeSubmission(await sub.status(BACKGROUND_CONTEXT));
		} catch (error) {
			this.#notify({ type: "unknown", id, reason: "Withdrawal persistence could not be confirmed" });
			this.#failSession(error instanceof Error ? error : new Error(String(error)));
		}
	}

	clearQueued(selected?: ReadonlySet<string>): string[] {
		const cleared: string[] = [];
		for (const [id, item] of [...this.#queued.entries()]) {
			if (item.cancelled || (selected && !selected.has(id))) continue;
			cleared.push(id);
			item.cancelled = true;
			if (item.sub) this.#trackQueue(this.#withdraw(id, item.sub));
		}
		return cleared;
	}

	async persisted(id: string): Promise<boolean> {
		if (!Number.isSafeInteger(Number(id)) || Number(id) <= 0) return false;
		if (!this.#storage) throw new Error("Persistent storage unavailable");
		const record = await this.#storage.entry(Number(id) as EntryId, BACKGROUND_CONTEXT);
		return record !== undefined;
	}

	validate(proposal: Proposal): boolean {
		if (!proposal || typeof proposal !== "object") return false;
		if (proposal.type === "cut") {
			return (
				typeof proposal.summary === "string" &&
				proposal.summary.trim().length > 0 &&
				Number.isFinite(proposal.tokensBefore) &&
				proposal.tokensBefore >= 0 &&
				(proposal.firstKeptEntryId === null ||
					this.#activeEntries.some((e) => String(e.id) === proposal.firstKeptEntryId))
			);
		}
		if (proposal.type !== "edit" || (proposal.text !== null && typeof proposal.text !== "string"))
			return false;
		return this.#activeEntries.some(
			(e) =>
				String(e.id) === proposal.targetId &&
				(e.kind === "custom_message" ||
					e.kind === "pi.user" ||
					e.kind === "pi.assistant" ||
					e.kind === "pi.toolResult" ||
					Boolean(e.model && e.model.length > 0)),
		);
	}

	async commit(
		proposal: Proposal,
		author: { principal: string; strategyId: string; operationId: string },
	): Promise<string> {
		if (this.#forkPromise) await this.#forkPromise;
		let entryId: number;
		const authorData = clean<Record<string, unknown>>(author);

		if (proposal.type === "cut") {
			const summaryText = `The conversation history before this point was compacted into the following summary:\n\n<summary>\n${proposal.summary}\n</summary>`;
			// SAFETY: Branded EntryId is assigned by numeric cast
			const firstKeptId =
				proposal.firstKeptEntryId !== null
					? (Number(proposal.firstKeptEntryId) as unknown as EntryId)
					: "self";
			const entryDraft: EntryDraft = {
				kind: CompactionEntry.kind,
				head: firstKeptId,
				model: [{ role: "user", content: [{ type: "text", text: summaryText }], timestamp: Date.now() }],
				// SAFETY: Compaction metadata conforms to Chord JsonValue
				data: {
					summary: proposal.summary,
					firstKeptEntryId: proposal.firstKeptEntryId,
					tokensBefore: proposal.tokensBefore,
					pakka: authorData,
				} as unknown as ChordJsonValue,
			};
			entryId = await this.#persist(async (tx) => {
				const entry = await tx.appendEntry(this.#conversation.id, entryDraft);
				return entry.id;
			});
		} else {
			// Two appends: intent followed by context edit
			await this.#persist(async (tx) => {
				await tx.appendEntry(this.#conversation.id, {
					kind: "pakka.context-intent",
					// SAFETY: Intent payload conforms to Chord JsonValue
					data: { ...authorData, proposal } as unknown as ChordJsonValue,
				});
			});

			// SAFETY: Branded EntryId is assigned by numeric cast
			const targetId = Number(proposal.targetId) as unknown as EntryId;
			entryId = await this.#persist(async (tx) => {
				const entry = await tx.appendEntry(this.#conversation.id, {
					kind: "pi.context_edit",
					edits: [
						proposal.text === null
							? { target: targetId, action: "omit" }
							: {
									target: targetId,
									action: "replace",
									messages: [{ role: "user", content: proposal.text, timestamp: Date.now() }],
								},
					],
					// SAFETY: Edit metadata conforms to Chord JsonValue
					data: { ...authorData, proposal } as unknown as ChordJsonValue,
				});
				return entry.id;
			});
		}

		await this.refreshCache();

		const strId = String(entryId);
		if (!(await this.persisted(strId))) throw new Error("Context commit has no physical receipt");
		return strId;
	}

	branch(id: string): void {
		const targetEntry = this.#allEntries.find((e) => String(e.id) === id);
		if (!targetEntry) throw new Error("Unknown branch target");
		const branchSource = this.#conversation;
		const source = String(branchSource.id);
		if (this.#managed) {
			const managed = this.#managedReady();
			if (exceedsSessionLimit(managed.state.conversationCount, managed.state.limits.maxConversations))
				throw new Error("Session Conversation limit exhausted");
			const registered = Object.values(managed.state.resources).find((ref) => ref.conversationId === source);
			if (!registered) throw new Error("Managed fork source is unregistered");
		}
		const cutoffIndex = this.#allEntries.findIndex((e) => String(e.id) === id);
		if (cutoffIndex >= 0) {
			this.#activeEntries = this.#allEntries.slice(0, cutoffIndex + 1);
		}
		// SAFETY: Branded EntryId is assigned by numeric cast
		const branchTargetId = Number(id) as unknown as EntryId;
		const prevFork = this.#forkPromise ?? Promise.resolve();
		const forkOp = prevFork
			.then(() => {
				const resource = this.#managed
					? Object.values(this.#managedReady().state.resources).find((ref) => ref.conversationId === source)
					: undefined;
				if (this.#managed && !resource) throw new Error("Managed fork source is unregistered");
				return branchSource.fork(
					branchTargetId,
					{
						ownership: { kind: "ownerless" },
						...(resource
							? {
									init: async (
										tx: Parameters<Parameters<Harness["commit"]>[0]>[0],
										created: ConversationId,
									) => {
										const state = await tx.doc(RuntimeDoc);
										if (state.resources[resource.key]?.conversationId !== source)
											throw new Error("Managed fork source changed");
										if (exceedsSessionLimit(state.conversationCount, state.limits.maxConversations))
											throw new MutationDenied("Session Conversation limit exhausted");
										state.conversationCount++;
										state.resources[resource.key] = {
											...resource,
											conversationId: String(created),
											incarnation: randomUUID(),
										};
									},
								}
							: {}),
					},
					BACKGROUND_CONTEXT,
				);
			})
			.then(async (forked) => {
				if (this.#disposed) return;
				this.#routes.delete(this.#conversation.id);
				this.#conversation = forked;
				this.#routes.set(forked.id, this);
				await this.#initStream();
				await this.refreshCache();
			})
			.catch(async (err) => {
				if (err instanceof MutationDenied) await this.refreshCache();
				else this.#failSession(err instanceof Error ? err : new Error(String(err)));
			})
			.finally(() => {
				if (this.#forkPromise === forkOp) {
					this.#forkPromise = undefined;
				}
			});
		this.#forkPromise = forkOp;
	}

	replacement(notify: (notice: Notice) => void, control: AdapterControl): Promise<DurableAdapter> {
		return DurableAdapter.create({ ...this.#options, reopenSessionFile: undefined }, notify, control);
	}

	async reload(): Promise<void> {
		try {
			await this.#refreshJournals(true);
			this.#historyConversationId = undefined;
			await this.refreshCache();
		} catch (error) {
			this.#failSession(error instanceof Error ? error : new Error(String(error)));
			throw error;
		}
	}

	async abortAndIdle(): Promise<void> {
		await this.#conversation.abort(BACKGROUND_CONTEXT).catch(() => {});
		await this.idle().catch(() => {});
	}

	async idle(): Promise<void> {
		if (this.#failedReason) return;
		let resolveFailure!: () => void;
		const failure = new Promise<void>((resolve) => {
			resolveFailure = resolve;
			if (this.#failedReason) resolve();
			else this.#failListeners.push(resolve);
		});
		try {
			await Promise.race([
				Promise.all([
					this.#run,
					this.#forkPromise,
					...this.#pendingQueue,
					this.#conversation.waitForIdle(BACKGROUND_CONTEXT),
				]),
				failure,
			]);
		} finally {
			const index = this.#failListeners.indexOf(resolveFailure);
			if (index >= 0) this.#failListeners.splice(index, 1);
		}
		await this.refreshCache();
	}

	async dispose(): Promise<void> {
		this.#feed.close();
		await Promise.all([...this.#pendingQueue]);
		this.#disposed = true;
		this.#contextSlots.clear();
		this.#statusEpoch++;
		this.#statusUnsubscribe?.();
		this.#statusUnsubscribe = undefined;
		this.#liveObservation?.detach();
		this.#liveObservation = undefined;
		await this.#conversation.abort(BACKGROUND_CONTEXT).catch(() => {});
		await this.#closeExecution();
		this.#previewEntries.clear();
		this.#previewEntriesBytes = 0;
		this.#savedPreview?.invalidate();
		this.#savedPreview = undefined;
		this.#previewPages.clear();
		this.#previewPagesBytes = 0;
		if (this.#lazyObservation) {
			this.#activeEntries = [];
			this.#allEntries = [];
			this.#contextMessages = [];
			this.#contributions = [];
			this.#executionCacheLoaded = false;
		}
		this.#routes.delete(this.#conversation.id);
		if (!this.#managed) {
			await this.#harness.close(BACKGROUND_CONTEXT);
			await this.#database?.close();
			await this.#releaseWriter?.();
		}
	}
}
