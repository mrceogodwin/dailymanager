# Workspace backup recovery

## Current release scope

The /restore screen supports local inspection of version 1 DailyManager workspace exports and on-device backups. The owner-only POST /api/workspace/restore/preview endpoint performs a read-only comparison against the active workspace and issues a short-lived confirmation only when the backup passes validation.

The preflight checks:

- backup format and version;
- active workspace identity;
- a 15 MB request limit and a 10,000-record review limit;
- record collection shape and required project/task/note/comment IDs;
- duplicate source IDs and task-to-project/comment-to-task references;
- existing project, task, note and comment IDs;
- member matching by normalized email and task assignee references;
- incomplete on-device snapshots and pending offline changes.

The endpoint returns preview_only: true and writes_performed: false. It does not mutate workspace data.

## Append-only restore

The owner-only POST /api/workspace/restore endpoint accepts a backup, the signed token from the latest preflight, and an explicit confirmation phrase.

The confirmation token:

- is signed with DAILYMANAGER_RESTORE_CONFIRMATION_SECRET;
- expires after 15 minutes;
- is bound to the authenticated user, active workspace, backup SHA-256 digest and preflight fingerprint;
- is revalidated against the current database state inside the restore transaction.

The restore operation:

1. Requires an authenticated workspace owner and same-origin request.
2. Re-validates the backup on the server. Client-side preview results are not trusted.
3. Locks the target workspace row inside a PostgreSQL transaction to serialize concurrent restore attempts.
4. Checks that the exact backup digest has not already been restored to that workspace.
5. Generates new database IDs for imported projects, tasks, notes and comments. Source IDs are used only to reconstruct references.
6. Builds a source-project-ID to new-project-ID map, then a source-task-ID to new-task-ID map.
7. Maps task assignees to existing workspace members by normalized email. Unmatched assignees remain unassigned.
8. Attributes imported comments to the workspace owner performing recovery; historical comment author identities are not recreated.
9. Inserts content records and a workspace activity audit event in the same transaction.
10. Commits all supported records together or rolls back the entire operation on failure.
11. Rejects a repeat import of the exact same backup digest for the same workspace.

The restore is append-only. It never truncates, deletes, overwrites or reuses existing workspace record IDs. Existing ID matches in the source backup are added as new copies, so owners should review conflict counts and avoid importing a backup that would create unwanted duplicates.

## Included and excluded data

Included:
- projects;
- tasks;
- workspace notes;
- task comments.

Excluded:
- billing payment history and provider references;
- subscription/customer records;
- historical activity events;
- workspace invitations and role grants;
- user accounts, password hashes and sessions;
- queued offline mutation replay.

Pending offline changes and incomplete on-device snapshots block restore until they are resolved. This prevents silent loss of unsynced or incomplete device data.

## Configuration

Set DAILYMANAGER_RESTORE_CONFIRMATION_SECRET as a separate sensitive variable in each Vercel environment. Use a different random value for Preview and Production. Never expose it to client-side code.

## Validation before production release

Before enabling this feature in Production:

- apply it first to an isolated Neon Preview branch;
- test a full export → preflight → restore round-trip;
- verify projects, task references, notes, comments and assignee mapping;
- verify existing records remain unchanged and restored records use new IDs;
- verify repeat restore of the same digest is rejected;
- verify invalid tokens, expired tokens, wrong workspaces, non-owners, malformed records and transaction failures make no partial changes;
- verify audit history is written only after a successful commit.

No restore-write test should be run against Production customer data.
