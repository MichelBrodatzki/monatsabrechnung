import { json } from '@sveltejs/kit';
import { actualMessage, loadPreview } from '$lib/server/actual';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	const data = await request.json().catch(() => null);
	if (typeof data?.id !== 'string' || typeof data.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(data.month)) {
		return json({ error: 'Ungültiges Budget oder ungültiger Monat.' }, { status: 400 });
	}
	try {
		return json(await loadPreview(data.id, data.month), { headers: { 'cache-control': 'no-store' } });
	} catch (error) {
		return json({ error: actualMessage(error) }, { status: 502 });
	}
};
