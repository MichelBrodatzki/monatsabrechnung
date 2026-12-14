import { env } from '$env/dynamic/private';
import { ActualError } from '$lib/actual';
import type { ActualSettings } from '$lib/types';
import { getBudgetConnection, listBudgets, type ActualConnection } from './database';

export function connectionFromFields(
	id: unknown, name: unknown, apiKey: unknown, password: unknown
): ActualConnection | undefined {
	if (
		typeof id !== 'string' || !id.trim() || id.length > 200 ||
		typeof name !== 'string' || !name.trim() || name.length > 120 ||
		typeof apiKey !== 'string' || !apiKey.trim() || apiKey.length > 4096 ||
		(password !== undefined && typeof password !== 'string')
	) return;
	return { id: id.trim(), name: name.trim(), apiKey: apiKey.trim(), password: password || undefined };
}

// Never include source text or JSON.parse errors in responses. Both may contain keys.
export function configuredBudgets(): Map<string, ActualConnection> {
	const raw = env.ACTUAL_BUDGETS_JSON;
	const result = new Map<string, ActualConnection>();
	if (!raw?.trim()) return result;

	let config;
	try {
		config = JSON.parse(raw);
	} catch {
		throw new ActualError('ACTUAL_BUDGETS_JSON enthält ungültiges JSON.');
	}
	if (!Array.isArray(config?.budgets)) {
		throw new ActualError('ACTUAL_BUDGETS_JSON benötigt eine Liste „budgets“.');
	}
	for (const [index, item] of config.budgets.entries()) {
		const connection = connectionFromFields(
			item?.syncId, item?.name, item?.apiKey, item?.encryptionPassword
		);
		if (!connection) {
			throw new ActualError(
				`Eintrag ${index + 1} in ACTUAL_BUDGETS_JSON ist ungültig. Bitte name, syncId, apiKey und ggf. encryptionPassword prüfen.`
			);
		}
		if (result.has(connection.id)) {
			throw new ActualError(`Eintrag ${index + 1} in ACTUAL_BUDGETS_JSON hat eine doppelte Sync-ID.`);
		}
		result.set(connection.id, connection);
	}
	return result;
}

export function budgetSettings(serverURL: string): ActualSettings {
	const configured = configuredBudgets();
	const saved = listBudgets(serverURL).filter(({ id }) => !configured.has(id));
	const managed = Array.from(configured.values(), ({ id, name }) => ({ id, name, readOnly: true }));
	const budgets = [...saved, ...managed].sort((a, b) => a.name.localeCompare(b.name, 'de'));
	return { serverURL, budgets };
}

export function resolveBudget(serverURL: string, id: string): ActualConnection | undefined {
	return configuredBudgets().get(id) ?? getBudgetConnection(serverURL, id);
}
