import { fork } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { env } from '$env/dynamic/private';
import { ActualError } from '$lib/actual';
import type { ActualPreview } from '$lib/types';
import { resolveBudget } from './actual-config';
import type { ActualConnection } from './database';

// The destination for all keys is controlled by the server operator, never by
// the browser, a tier definition or a restored backup.
export function actualServer(): string {
	if (!env.ACTUAL_SERVER_URL) return '';
	try {
		const url = new URL(env.ACTUAL_SERVER_URL);
		if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return '';
		return url.href.replace(/\/+$/, '');
	} catch {
		return '';
	}
}

const messages: Record<string, string> = {
	'token-expired': 'Actual hat den API-Schlüssel abgelehnt.',
	'budget-not-found': 'Budget nicht gefunden. Bitte Sync-ID und Zugriffsrechte prüfen.',
	'missing-key': 'Dieses Budget benötigt ein Verschlüsselungspasswort.',
	'decryption-failure': 'Das Budget konnte nicht entschlüsselt werden.',
	'network-failure': 'Der Actual-Server ist nicht erreichbar.',
	'missing-month': 'Dieser Monat ist in Actual nicht verfügbar.',
	'timeout': 'Zeitüberschreitung beim Abrufen des Budgets.',
	'projection': 'Bitte die Automationen und den Abrechnungsmonat in Actual prüfen.'
};

type Reply = { priorities: ActualPreview['priorities'] } | { error: string };

async function download(connection: ActualConnection, month?: string) {
	const serverURL = actualServer();
	if (!serverURL) throw new ActualError('ACTUAL_SERVER_URL fehlt oder ist ungültig.');
	const dataDir = await mkdtemp(join(tmpdir(), 'monatsabrechnung-'));
	try {
		const reply = await new Promise<Reply>((resolveReply, reject) => {
			// A dedicated process isolates Actual's global login and database. Pass
			// secrets only via IPC and discard SDK logs, including download errors.
			const child = fork(resolve('actual/reader.mjs'), [], {
				// The reader only needs the selected budget, sent over IPC.
				env: { ...process.env, ACTUAL_BUDGETS_JSON: undefined },
				execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc']
			});
			let result: Reply = { error: 'failed' };
			const timer = setTimeout(() => {
				result = { error: 'timeout' };
				child.kill('SIGKILL');
			}, 90000);
			child.once('message', (message: Reply) => { result = message; });
			child.once('error', reject);
			child.once('close', () => {
				clearTimeout(timer);
				resolveReply(result);
			});
			child.send({ serverURL, ...connection, month, dataDir });
		});
		if ('error' in reply) {
			throw new ActualError(messages[reply.error] ?? 'Abruf fehlgeschlagen. Bitte die Verbindung zu Actual prüfen.');
		}
		return reply.priorities;
	} finally {
		await rm(dataDir, { recursive: true, force: true });
	}
}

export async function testConnection(connection: ActualConnection) {
	await download(connection);
}

export async function loadPreview(id: string, month: string): Promise<ActualPreview> {
	const connection = resolveBudget(actualServer(), id);
	if (!connection) throw new ActualError('Budget nicht verbunden. Bitte unter Einstellungen die Sync-ID erneut verbinden.');
	const priorities = await download(connection, month);
	return {
		budget: { id, name: connection.name },
		month,
		fetchedAt: new Date().toISOString(),
		priorities
	};
}

export function actualMessage(error: unknown): string {
	return error instanceof ActualError ? error.message : 'Actual Budget konnte nicht geladen werden. Bitte die Verbindung prüfen.';
}
