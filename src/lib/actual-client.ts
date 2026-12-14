import type { ActualPreview, ActualSettings } from './types';

export async function actualRequest<T = ActualSettings>(
	path = '', data?: object, method = data ? 'POST' : 'GET'
): Promise<T> {
	const response = await fetch('/api/actual' + path, {
		method,
		headers: { 'content-type': 'application/json' },
		body: data ? JSON.stringify(data) : undefined
	});
	const result = await response.json().catch(() => null);
	if (!response.ok || !result) throw new Error(result?.error || 'Actual Budget ist nicht erreichbar.');
	return result;
}

export function previewBudget(id: string, month: string) {
	return actualRequest<ActualPreview>('/preview', { id, month });
}
