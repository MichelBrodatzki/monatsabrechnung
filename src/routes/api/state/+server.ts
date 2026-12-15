import { isDeepStrictEqual } from 'node:util';
import { json } from '@sveltejs/kit';
import { hasActualGoals, refreshActualTiers } from '$lib/actual';
import { parseHouseholdState } from '$lib/household';
import { actualMessage, loadPreview } from '$lib/server/actual';
import { readState, writeState } from '$lib/server/database';
import type { RequestHandler } from './$types';
import type { HouseholdState } from '$lib/types';

export const GET: RequestHandler = () => {
	return json(readState(), { headers: { 'cache-control': 'no-store' } });
};

function conflict() {
	return json({ error: 'Die Abrechnung wurde bereits geändert. Bitte neu laden.' }, { status: 409 });
}

export const PUT: RequestHandler = async ({ request, url }) => {
	const raw = await request.text();
	if (raw.length > 2_000_000) {
		return json({ error: 'Die Datensicherung ist zu groß.' }, { status: 413 });
	}

	let state: HouseholdState;
	try {
		state = parseHouseholdState(JSON.parse(raw));
	} catch {
		return json({ error: 'Ungültiges Datenformat.' }, { status: 400 });
	}

	// Explicit backup restores include completed, possibly disconnected months.
	// Ordinary autosaves cannot overwrite a snapshot or implicitly reopen it.
	const close = url.searchParams.get('close');
	const reopen = url.searchParams.get('reopen');
	if (url.searchParams.get('restore') !== '1') {
		const previous = readState();
		const finals = previous.statements.filter((entry) => entry.status === 'final');
		const submitted = state.statements.filter((entry) => entry.status === 'final');
		if (!isDeepStrictEqual(finals, submitted)) return conflict();

		if (close || reopen) {
			const statement = state.statements.find((entry) => entry.id === (close || reopen));
			if (!statement || statement.status !== (close ? 'draft' : 'final')) return conflict();
			if (close && statement.tiers.some(hasActualGoals)) {
				try {
					statement.tiers = await refreshActualTiers(statement, loadPreview);
				} catch (error) {
					return json({ error: actualMessage(error) }, { status: 502 });
				}
				// Don't replace changes saved by someone else during the download.
				if (!isDeepStrictEqual(previous, readState())) return conflict();
			}
			statement.status = close ? 'final' : 'draft';
			statement.updatedAt = new Date().toISOString();
			try {
				parseHouseholdState(state);
			} catch {
				return json({ error: 'Ungültige Zielbeträge.' }, { status: 400 });
			}
		}
	}

	writeState(state);
	return json(close || reopen ? { state } : { ok: true });
};
