import { DatabaseSync } from "node:sqlite";
import { closeSync, existsSync, openSync } from "node:fs";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { PocketLoginAuthority, PocketLoginSnapshot } from "./pocket-people.ts";

type Login = { id: string; personId: string; expiresAt: number };
type Operation = { id: string; person: string; intent: string; phase: string };
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
function bounded(value: string) {
	if (typeof value !== "string" || value.length < 1 || value.length > 512)
		throw new Error("Invalid authority identity");
}

/** Trusted local host component. The enrollment file belongs outside business backups.
 * This class is not a network endpoint: callers must establish OS enrollment before constructing it.
 * Credentials issued here are distinct from browser login tokens; only their digests are persisted.
 */
export class HostLoginAuthority implements PocketLoginAuthority {
	private readonly db: DatabaseSync;
	private readonly sessionId: string;
	constructor(file: string, sessionId: string, options?: { enroll: true }) {
		bounded(sessionId);
		this.sessionId = sessionId;
		if (options?.enroll) closeSync(openSync(file, "wx", 0o600));
		else if (!existsSync(file)) throw new Error("Host authority is not enrolled");
		this.db = new DatabaseSync(file);
		this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
   CREATE TABLE IF NOT EXISTS identity (singleton INTEGER PRIMARY KEY CHECK(singleton=1), session TEXT NOT NULL, initialized INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY, active INTEGER NOT NULL, canManage INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS logins (id TEXT PRIMARY KEY, personId TEXT NOT NULL, expiresAt INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS retired (id TEXT PRIMARY KEY, transition TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS credentials (digest TEXT PRIMARY KEY, login TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS operations (id TEXT PRIMARY KEY, person TEXT NOT NULL, intent TEXT NOT NULL, phase TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS restores (id TEXT PRIMARY KEY);`);
		if (options?.enroll) this.db.prepare("INSERT INTO identity VALUES(1,?,0)").run(sessionId);
		const identity = this.db.prepare("SELECT session FROM identity WHERE singleton=1").get();
		if (!identity || identity.session !== sessionId) {
			this.db.close();
			throw new Error("authority identity mismatch");
		}
	}
	private transaction<T>(fn: () => T): T {
		this.db.exec("BEGIN IMMEDIATE");
		try {
			const value = fn();
			this.db.exec("COMMIT");
			return value;
		} catch (e) {
			this.db.exec("ROLLBACK");
			throw e;
		}
	}
	private identity(snapshot: PocketLoginSnapshot) {
		if (snapshot.sessionId !== this.sessionId) throw new Error("authority identity mismatch");
		const stored = this.db.prepare("SELECT session FROM identity WHERE singleton=1").get();
		if (stored && stored.session !== this.sessionId) throw new Error("authority identity mismatch");
	}
	initialize(snapshot: PocketLoginSnapshot) {
		this.transaction(() => {
			this.identity(snapshot);
			if (this.db.prepare("SELECT initialized FROM identity WHERE singleton=1").get()?.initialized === 1)
				return;
			this.db.prepare("UPDATE identity SET initialized=1 WHERE singleton=1").run();
			for (const person of snapshot.people)
				this.db
					.prepare("INSERT INTO people VALUES(?,?,?)")
					.run(person.id, person.active ? 1 : 0, person.canManage ? 1 : 0);
			for (const login of snapshot.logins) {
				this.db.prepare("INSERT INTO logins VALUES(?,?,?)").run(login.id, login.personId, login.expiresAt);
				if (!login.active) this.db.prepare("INSERT INTO retired VALUES(?,?)").run(login.id, "initial");
			}
		});
	}
	private login(id: string, personId?: string): Login {
		const row = this.db.prepare("SELECT * FROM logins WHERE id=?").get(id) as Login | undefined;
		if (
			!row ||
			(personId !== undefined && row.personId !== personId) ||
			row.expiresAt <= Date.now() ||
			this.db.prepare("SELECT active FROM people WHERE id=?").get(row.personId)?.active !== 1
		)
			throw new Error("authority denied");
		return row;
	}
	check(id: string, personId: string) {
		this.login(id, personId);
		if (this.db.prepare("SELECT id FROM retired WHERE id=?").get(id)) throw new Error("authority denied");
	}
	prepare(before: PocketLoginSnapshot, after: PocketLoginSnapshot) {
		const transition = randomUUID();
		const owned = new Set<string>();
		this.transaction(() => {
			this.identity(before);
			this.identity(after);
			for (const login of before.logins)
				if (login.active && !after.logins.some((s) => s.id === login.id && s.active)) {
					const saved = this.db.prepare("SELECT personId FROM logins WHERE id=?").get(login.id);
					if (saved && saved.personId !== login.personId) throw new Error("authority identity mismatch");
					const result = this.db
						.prepare("INSERT OR IGNORE INTO retired VALUES(?,?)")
						.run(login.id, transition);
					if (result.changes === 1) owned.add(login.id);
				}
			for (const person of before.people) {
				const next = after.people.find((p) => p.id === person.id);
				if (person.active && !next?.active)
					this.db.prepare("UPDATE people SET active=0 WHERE id=?").run(person.id);
				if (person.canManage && !next?.canManage)
					this.db.prepare("UPDATE people SET canManage=0 WHERE id=?").run(person.id);
			}
		});
		return {
			checkRetired: (id: string, personId: string) => {
				if (!owned.has(id)) return this.check(id, personId);
				this.login(id, personId);
				if (this.db.prepare("SELECT transition FROM retired WHERE id=?").get(id)?.transition !== transition)
					throw new Error("authority denied");
			},
			commit: () =>
				this.transaction(() => {
					for (const person of after.people) {
						const prior = before.people.find((p) => p.id === person.id);
						if (!prior)
							this.db
								.prepare("INSERT INTO people VALUES(?,?,?)")
								.run(person.id, person.active ? 1 : 0, person.canManage ? 1 : 0);
						else if (!prior.canManage && person.canManage)
							this.db.prepare("UPDATE people SET canManage=1 WHERE id=? AND active=1").run(person.id);
					}
					for (const login of after.logins)
						if (login.active && !before.logins.some((s) => s.id === login.id)) {
							if (
								this.db.prepare("SELECT id FROM retired WHERE id=?").get(login.id) ||
								this.db.prepare("SELECT active FROM people WHERE id=?").get(login.personId)?.active !== 1
							)
								throw new Error("authority denied");
							this.db
								.prepare("INSERT INTO logins VALUES(?,?,?)")
								.run(login.id, login.personId, login.expiresAt);
						}
				}),
		};
	}
	/** OS restore/rollback only. Retire all currently known logins, including those absent
	 * from an old backup. Re-entry of this restore must not revoke later recovery logins. */
	retireForRestore(id: string) {
		bounded(id);
		this.transaction(() => {
			if (this.db.prepare("SELECT id FROM restores WHERE id=?").get(id)) return;
			this.db.prepare("INSERT OR IGNORE INTO retired SELECT id, ? FROM logins").run("restore:" + id);
			this.db.prepare("INSERT INTO restores VALUES(?)").run(id);
		});
	}
	private manage(personId: string) {
		if (this.db.prepare("SELECT canManage FROM people WHERE id=?").get(personId)?.canManage !== 1)
			throw new Error("authority denied");
	}
	issue(id: string, personId: string): string {
		return this.transaction(() => {
			this.check(id, personId);
			this.manage(personId);
			const secret = randomBytes(32).toString("base64url");
			this.db.prepare("INSERT INTO credentials VALUES(?,?)").run(hash(secret), id);
			return secret;
		});
	}
	private authenticate(secret: string): Login {
		if (typeof secret !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(secret))
			throw new Error("authority denied");
		const credential = this.db.prepare("SELECT login FROM credentials WHERE digest=?").get(hash(secret));
		if (!credential) throw new Error("authority denied");
		const row = this.login(String(credential.login));
		this.check(row.id, row.personId);
		this.manage(row.personId);
		return row;
	}
	revoke(secret: string, id: string) {
		this.transaction(() => {
			const actor = this.authenticate(secret),
				target = this.login(id);
			if (actor.personId !== target.personId) throw new Error("authority denied");
			this.db.prepare("INSERT OR REPLACE INTO retired VALUES(?,?)").run(id, randomUUID());
		});
	}
	accept(secret: string, id: string, intent: string): Operation & { execute: boolean } {
		bounded(id);
		bounded(intent);
		return this.transaction(() => {
			const actor = this.authenticate(secret);
			const prior = this.db.prepare("SELECT * FROM operations WHERE id=?").get(id) as Operation | undefined;
			if (prior) {
				if (prior.person !== actor.personId || prior.intent !== intent)
					throw new Error("authority request conflict");
				return { ...prior, execute: false };
			}
			if (
				this.db
					.prepare("SELECT id FROM operations WHERE phase IN ('accepted','unknown','failed-held') LIMIT 1")
					.get()
			)
				throw new Error("authority request conflict");
			this.db.prepare("INSERT INTO operations VALUES(?,?,?,'accepted')").run(id, actor.personId, intent);
			return { id, person: actor.personId, intent, phase: "accepted", execute: true };
		});
	}
	lookup(secret: string, id: string): Operation | { id: string; phase: "unknown" } {
		return this.transaction(() => {
			const actor = this.authenticate(secret);
			return (
				(this.db.prepare("SELECT * FROM operations WHERE id=? AND person=?").get(id, actor.personId) as
					| Operation
					| undefined) ?? { id, phase: "unknown" }
			);
		});
	}
	/** Called only by the trusted executor of an accepted operation; revocation does not kill it. */
	finish(id: string, phase: "completed" | "failed-held" | "not-activated" | "unknown") {
		this.db.prepare("UPDATE operations SET phase=? WHERE id=? AND phase='accepted'").run(phase, id);
	}
	/** Trusted executor only: call after observing durable evidence for this exact intent.
	 * No execution permission is returned. Network clients cannot assert completion.
	 */
	reconcile(id: string, intent: string, phase: "completed" | "failed-held" | "not-activated") {
		this.transaction(() => {
			const row = this.db.prepare("SELECT intent, phase FROM operations WHERE id=?").get(id);
			if (!row || row.intent !== intent) throw new Error("authority request conflict");
			if (row.phase === phase) return;
			if (!["accepted", "unknown"].includes(String(row.phase))) throw new Error("authority request conflict");
			this.db.prepare("UPDATE operations SET phase=? WHERE id=?").run(phase, id);
		});
	}
	close() {
		this.db.close();
	}
}
