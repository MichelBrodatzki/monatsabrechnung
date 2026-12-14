import type { ActualPreview, Statement, Tier } from './types';

export class ActualError extends Error {}

export function validActualSources(statement: Statement): boolean {
	const used = new Set<string>();
	for (const { actual, goals } of statement.tiers) {
		if (actual === undefined) continue;
		if (
			!actual || goals.length !== 1 || goals[0].amount === null ||
			typeof actual.budgetId !== 'string' || !actual.budgetId.trim() ||
			typeof actual.budgetName !== 'string' || !actual.budgetName.trim() ||
			!Array.isArray(actual.priorities) || !actual.priorities.length
		) return false;
		if (actual.fetchedAt === null) {
			if (statement.status === 'final' || goals[0].amount !== 0) return false;
		} else if (typeof actual.fetchedAt !== 'string' || !Number.isFinite(Date.parse(actual.fetchedAt))) {
			return false;
		}
		for (const priority of actual.priorities) {
			const key = JSON.stringify([actual.budgetId, priority]);
			if (!Number.isSafeInteger(priority) || priority < 0 || used.has(key)) return false;
			used.add(key);
		}
	}
	return true;
}

export function selectedAmount(preview: ActualPreview, priorities: number[]): number {
	let total = 0;
	for (const priority of priorities) {
		const row = preview.priorities.find((item) => item.priority === priority);
		if (!row) {
			throw new ActualError(`„${preview.budget.name}“ hat keine Automationen mit Priorität ${priority}. Bitte die Stufe bearbeiten.`);
		}
		total += row.amount;
		if (!Number.isSafeInteger(total) || row.amount < 0) throw new ActualError('Ungültiger Zielbetrag.');
	}
	return total;
}

type PreviewLoader = (budgetId: string, month: string) => Promise<ActualPreview>;

// Resolve the entire statement from one projection per distinct budget. Never
// partially update a month when an individual connection or priority fails.
export async function refreshActualTiers(statement: Statement, load: PreviewLoader): Promise<Tier[]> {
	if (statement.status === 'final') return statement.tiers;
	const { tiers, month } = statement;
	const previews = new Map<string, ActualPreview>();
	for (const { actual } of tiers) {
		if (!actual || previews.has(actual.budgetId)) continue;
		const preview = await load(actual.budgetId, month);
		if (preview.budget.id !== actual.budgetId || preview.month !== month) {
			throw new ActualError('Die Antwort von Actual passt nicht zur Abrechnung.');
		}
		previews.set(actual.budgetId, preview);
	}
	return tiers.map((tier) => {
		if (!tier.actual) return tier;
		const preview = previews.get(tier.actual.budgetId)!;
		const amount = selectedAmount(preview, tier.actual.priorities);
		return {
			...tier,
			goals: [{ ...tier.goals[0], amount }],
			actual: { ...tier.actual, budgetName: preview.budget.name, fetchedAt: preview.fetchedAt }
		};
	});
}
