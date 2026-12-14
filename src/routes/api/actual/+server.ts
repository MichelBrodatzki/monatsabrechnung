import { json } from '@sveltejs/kit';
import { actualMessage, actualServer, testConnection } from '$lib/server/actual';
import { budgetSettings, configuredBudgets, connectionFromFields } from '$lib/server/actual-config';
import { removeBudget, storeBudget } from '$lib/server/database';
import type { RequestHandler } from './$types';

function settings() {
	try {
		return json(budgetSettings(actualServer()), { headers: { 'cache-control': 'no-store' } });
	} catch (error) {
		return json({ error: actualMessage(error) }, { status: 500 });
	}
}

export const GET: RequestHandler = () => settings();

const change: RequestHandler = async ({ request }) => {
	const data = await request.json().catch(() => null);
	if (typeof data?.id !== 'string' || !data.id.trim() || data.id.length > 200) {
		return json({ error: 'Bitte eine Sync-ID eingeben.' }, { status: 400 });
	}
	const id = data.id.trim();
	try {
		if (configuredBudgets().has(id)) {
			return json({ error: 'Dieses Budget wird über ACTUAL_BUDGETS_JSON verwaltet und ist schreibgeschützt.' }, { status: 403 });
		}
		if (request.method === 'DELETE') {
			removeBudget(actualServer(), id);
		} else {
			const connection = connectionFromFields(id, data.name, data.apiKey, data.password);
			if (!connection) {
				return json({ error: 'Bitte Budgetname und API-Schlüssel eingeben.' }, { status: 400 });
			}
			await testConnection(connection);
			storeBudget(actualServer(), connection);
		}
		return settings();
	} catch (error) {
		return json({ error: actualMessage(error) }, { status: 422 });
	}
};

export const POST = change;
export const DELETE = change;
