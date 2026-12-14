import Database from 'better-sqlite3';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { env } from '$env/dynamic/private';
import { createDefaultState } from '$lib/default-state';
import { parseHouseholdState } from '$lib/household';
import type { ActualBudget, HouseholdState } from '$lib/types';

export interface AuthUser {
	subject: string;
	displayName: string;
	groups: string[];
}

export interface AuthFlow {
	codeVerifier: string;
	state: string;
	nonce: string;
	returnTo: string;
}

const databasePath = resolve(env.DATABASE_PATH || 'data/monatsabrechnung.db');
mkdirSync(dirname(databasePath), { recursive: true });

const database = new Database(databasePath);
database.pragma('journal_mode = WAL');
database.pragma('foreign_keys = ON');
database.exec(`
	CREATE TABLE IF NOT EXISTS app_state (
		id INTEGER PRIMARY KEY CHECK (id = 1),
		payload TEXT NOT NULL,
		updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
	);

	CREATE TABLE IF NOT EXISTS actual_budgets (
		server TEXT NOT NULL,
		id TEXT NOT NULL,
		name TEXT NOT NULL,
		credentials BLOB NOT NULL,
		PRIMARY KEY (server, id)
	);

	CREATE TABLE IF NOT EXISTS auth_sessions (
		token_hash TEXT PRIMARY KEY,
		subject TEXT NOT NULL,
		display_name TEXT NOT NULL,
		groups_json TEXT NOT NULL,
		expires_at INTEGER NOT NULL,
		created_at INTEGER NOT NULL
	);

	CREATE INDEX IF NOT EXISTS auth_sessions_expires_at
		ON auth_sessions (expires_at);

	CREATE TABLE IF NOT EXISTS auth_flows (
		token_hash TEXT PRIMARY KEY,
		code_verifier TEXT NOT NULL,
		state TEXT NOT NULL,
		nonce TEXT NOT NULL,
		return_to TEXT NOT NULL,
		expires_at INTEGER NOT NULL
	);

	CREATE INDEX IF NOT EXISTS auth_flows_expires_at
		ON auth_flows (expires_at);
`);

const readStatement = database.prepare('SELECT payload FROM app_state WHERE id = 1');
const writeStatement = database.prepare(`
	INSERT INTO app_state (id, payload, updated_at)
	VALUES (1, ?, CURRENT_TIMESTAMP)
	ON CONFLICT(id) DO UPDATE SET
		payload = excluded.payload,
		updated_at = CURRENT_TIMESTAMP
`);
const insertSessionStatement = database.prepare(`
	INSERT INTO auth_sessions (
		token_hash, subject, display_name, groups_json, expires_at, created_at
	) VALUES (?, ?, ?, ?, ?, ?)
`);
const readSessionStatement = database.prepare(`
	SELECT subject, display_name, groups_json, expires_at
	FROM auth_sessions
	WHERE token_hash = ?
`);
const deleteSessionStatement = database.prepare(
	'DELETE FROM auth_sessions WHERE token_hash = ?'
);
const purgeSessionsStatement = database.prepare(
	'DELETE FROM auth_sessions WHERE expires_at <= ?'
);
const insertFlowStatement = database.prepare(`
	INSERT INTO auth_flows (
		token_hash, code_verifier, state, nonce, return_to, expires_at
	) VALUES (?, ?, ?, ?, ?, ?)
`);
const readFlowStatement = database.prepare(`
	SELECT code_verifier, state, nonce, return_to, expires_at
	FROM auth_flows
	WHERE token_hash = ?
`);
const deleteFlowStatement = database.prepare('DELETE FROM auth_flows WHERE token_hash = ?');
const purgeFlowsStatement = database.prepare('DELETE FROM auth_flows WHERE expires_at <= ?');

export function readState(): HouseholdState {
	const row = readStatement.get() as { payload: string } | undefined;
	if (row) return parseHouseholdState(JSON.parse(row.payload));

	const state = createDefaultState();
	writeStatement.run(JSON.stringify(state));
	return state;
}

export function writeState(state: HouseholdState): void {
	writeStatement.run(JSON.stringify(state));
}

export function createAuthSession(user: AuthUser, expiresAt: number): string {
	const token = randomToken();
	const now = epochSeconds();
	purgeSessionsStatement.run(now);
	insertSessionStatement.run(
		hashToken(token),
		user.subject,
		user.displayName,
		JSON.stringify(user.groups),
		expiresAt,
		now
	);
	return token;
}

export function readAuthSession(token: string): AuthUser | null {
	const now = epochSeconds();
	const row = readSessionStatement.get(hashToken(token)) as
		| {
				subject: string;
				display_name: string;
				groups_json: string;
				expires_at: number;
		  }
		| undefined;
	if (!row) return null;
	if (row.expires_at <= now) {
		deleteSessionStatement.run(hashToken(token));
		return null;
	}

	try {
		const groups = JSON.parse(row.groups_json) as unknown;
		return {
			subject: row.subject,
			displayName: row.display_name,
			groups: Array.isArray(groups)
				? groups.filter((group): group is string => typeof group === 'string')
				: []
		};
	} catch {
		deleteSessionStatement.run(hashToken(token));
		return null;
	}
}

export function deleteAuthSession(token: string): void {
	deleteSessionStatement.run(hashToken(token));
}

export function createAuthFlow(flow: AuthFlow, expiresAt: number): string {
	const token = randomToken();
	const now = epochSeconds();
	purgeFlowsStatement.run(now);
	insertFlowStatement.run(
		hashToken(token),
		flow.codeVerifier,
		flow.state,
		flow.nonce,
		flow.returnTo,
		expiresAt
	);
	return token;
}

export function consumeAuthFlow(token: string): AuthFlow | null {
	const tokenHash = hashToken(token);
	const row = readFlowStatement.get(tokenHash) as
		| {
				code_verifier: string;
				state: string;
				nonce: string;
				return_to: string;
				expires_at: number;
		  }
		| undefined;
	deleteFlowStatement.run(tokenHash);
	if (!row || row.expires_at <= epochSeconds()) return null;
	return {
		codeVerifier: row.code_verifier,
		state: row.state,
		nonce: row.nonce,
		returnTo: row.return_to
	};
}

function randomToken(): string {
	return randomBytes(32).toString('base64url');
}

function hashToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

function epochSeconds(): number {
	return Math.floor(Date.now() / 1000);
}

// Keep credentials out of the state payload and JSON backups. A copy of the
// SQLite database by itself does not contain the decryption key.
function actualKey(create = false): Buffer {
	const path = databasePath + '.actual-key';
	if (create && !existsSync(path)) {
		writeFileSync(path, randomBytes(32), { flag: 'wx', mode: 0o600 });
	}
	return readFileSync(path);
}

export type ActualConnection = ActualBudget & { apiKey: string; password?: string };

export function listBudgets(server: string): ActualBudget[] {
	return database.prepare('SELECT id, name FROM actual_budgets WHERE server = ? ORDER BY name')
		.all(server) as ActualBudget[];
}

export function storeBudget(server: string, connection: ActualConnection) {
	const { id, name, apiKey, password } = connection;
	const iv = randomBytes(12);
	const cipher = createCipheriv('aes-256-gcm', actualKey(true), iv);
	cipher.setAAD(Buffer.from(JSON.stringify([server, id])));
	const data = cipher.update(JSON.stringify({ apiKey, password }), 'utf8');
	const credentials = Buffer.concat([iv, data, cipher.final(), cipher.getAuthTag()]);
	database.prepare(`
		INSERT INTO actual_budgets (server, id, name, credentials) VALUES (?, ?, ?, ?)
		ON CONFLICT (server, id) DO UPDATE SET name = excluded.name, credentials = excluded.credentials
	`).run(server, id, name, credentials);
}

export function getBudgetConnection(server: string, id: string): ActualConnection | undefined {
	const row = database.prepare('SELECT name, credentials FROM actual_budgets WHERE server = ? AND id = ?')
		.get(server, id) as { name: string; credentials: Buffer } | undefined;
	if (!row) return;
	const data = row.credentials;
	const cipher = createDecipheriv('aes-256-gcm', actualKey(), data.subarray(0, 12));
	cipher.setAAD(Buffer.from(JSON.stringify([server, id])));
	cipher.setAuthTag(data.subarray(-16));
	const clear = Buffer.concat([cipher.update(data.subarray(12, -16)), cipher.final()]);
	return { id, name: row.name, ...JSON.parse(clear.toString('utf8')) };
}

export function removeBudget(server: string, id: string) {
	database.prepare('DELETE FROM actual_budgets WHERE server = ? AND id = ?').run(server, id);
}
