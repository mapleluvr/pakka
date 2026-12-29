/** Host composition APIs for the WebUI product. Imports allocate no identities, writers or listeners. */
export { createPocketHooks } from "./pocket-hooks.js";
export type {
	PocketHooks,
	PocketHooksOptions,
	PocketHooksClient,
	PocketHookView,
	PocketHookMutation,
	PocketHookCredentials,
	PocketHookResult,
	PocketHookDelivery,
	PocketHookCreate,
	PocketHookChange,
	PocketHookPost,
} from "./pocket-hooks.js";
export { createPocketMemory } from "./pocket-memory.js";
export type {
	PocketMemory,
	PocketMemoryPreparation,
	PocketMemoryContext,
	PocketMemoryProject,
	PocketMemoryView,
	PocketMemoryLesson,
	PocketMemoryProposal,
	PocketMemoryMutation,
	PocketMemoryAdd,
	PocketMemoryChange,
	PocketMemoryClient,
} from "./pocket-memory.js";
export { createPocketSchedules } from "./pocket-schedules.js";
export type {
	PocketSchedule,
	PocketScheduleInput,
	PocketScheduleClient,
	PocketSchedules,
	PocketSchedulesPreparation,
	ScheduleDeliveries,
	PocketScheduleContext,
} from "./pocket-schedules.js";
export { createPocketNotifications } from "./pocket-notifications.js";
export type {
	PocketNotifications,
	PocketNotificationsOptions,
	PocketNotificationClient,
	PocketNotificationOriginal,
	PocketNotificationStatus,
	PocketNotificationPreferences,
	PocketNotificationEvent,
	PocketNotificationReceipt,
	PocketNotificationKind,
} from "./pocket-notifications.js";
export { createPocketBrowser } from "./pocket-browser.js";
export type {
	PocketBrowser,
	PocketBrowserOptions,
	PocketBrowserClient,
	PocketBrowserView,
	PocketBrowserEffect,
} from "./pocket-browser.js";
export { createPocketApprovals, approvalTool } from "./pocket-approvals.js";
export type {
	PocketApproval,
	PocketApprovals,
	PocketApprovalClient,
	PocketApprovalsOptions,
} from "./pocket-approvals.js";
export { createPocketFiles, PocketFileConflict } from "./pocket-files.js";
export type {
	PocketFiles,
	PocketFilesOptions,
	PocketFilesClient,
	PocketFileRoot,
	PocketFileAddress,
	PocketFileRootView,
	PocketFileView,
	PocketFileListing,
	PocketFileExport,
	PocketFileEffect,
	PocketFileWrite,
	PocketFileUpload,
	PocketGitChanges,
	PocketGitBranch,
	PocketGitWorktree,
} from "./pocket-files.js";
export {
	createPocketCollaboration,
	PocketCollaborationConflict,
	PocketCollaborationRefusal,
} from "./pocket-collaboration.js";
export type {
	PocketCollaboration,
	PocketCollaborationOptions,
	PocketCollaborationClient,
	PocketCollaborationView,
	PocketChatMessage,
	PocketChatInput,
	PocketNote,
	PocketDriver,
	PocketDriverInput,
	PocketPresence,
} from "./pocket-collaboration.js";
export {
	createPocketPeople,
	PocketPeopleChangeRefused,
	inspectPocketOwner,
	recoverPocketOwner,
	revokeRestoredPocketAccess,
} from "./pocket-people.js";
export { createHostManagementHandler } from "./host-management.js";
export type { HostManagementOptions, HostManagementAction } from "./host-management.js";
export { HostLoginAuthority } from "./host-login-authority.js";
export type { PocketOwnerRecovery, PocketLoginAuthority, PocketLoginSnapshot } from "./pocket-people.js";
export type {
	PocketPeople,
	PocketPeopleOptions,
	PocketPerson,
	PocketSession,
	PocketAuthority,
	PocketAuthorityLease,
	PocketPermission,
	PocketInvite,
	PocketRole,
} from "./pocket-people.js";
export { createPocketCredentials, PocketCredentialConflict } from "./pocket-credentials.js";
export type {
	PocketCredentials,
	PocketCredentialsOptions,
	PocketCredentialStatus,
	PocketCredentialWrite,
	PocketCredentialClient,
} from "./pocket-credentials.js";
export {
	resolveDirectory,
	listDirectories,
	createDirectory,
	DirectoryCreationRefused,
	directoryWithin,
} from "./pocket-directories.js";
export type { PocketDirectories, DirectoryCreation } from "./pocket-directories.js";
export {
	createPocketWorkspace,
	PocketMetadataConflict,
	PocketInputLookupUnsupported,
	PocketWorkDenied,
	PocketConfigurationRefused,
	PocketModelNotAllowedError,
} from "./pocket-workspace.js";
export { scopeContentReference, scopeConversationEntries } from "./pocket-history.js";
export type {
	PocketWorkspace,
	PocketWorkspaceOptions,
	PocketWorkspaceClient,
	PocketConversationSource,
	PocketConfiguration,
	PocketCreate,
	PocketNavigation,
	PocketMetadataInput,
	PocketFork,
	PocketInput,
	PocketInputReceipt,
	PocketInputHistory,
} from "./pocket-workspace.js";
