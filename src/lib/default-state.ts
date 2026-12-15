import { exampleTiers } from './tiers';
import type { HouseholdState } from './types';

export function createDefaultState(): HouseholdState {
	const createdAt = '2026-07-01T08:00:00.000Z';
	const personIds = ['person-1', 'person-2'];

	return {
		version: 3,
		persons: [
			{ id: 'person-1', name: 'Person 1', active: true, createdAt },
			{ id: 'person-2', name: 'Person 2', active: true, createdAt }
		],
		statements: [
			{
				id: 'statement-2026-07',
				month: '2026-07',
				status: 'draft',
				personalIncomes: personIds.map((personId) => ({
					id: `income-${personId}`, personId, label: 'Gehalt', amount: 600000
				})),
				specialIncomes: [],
				tiers: exampleTiers(personIds, true),
				personIds,
				personNames: { 'person-1': 'Person 1', 'person-2': 'Person 2' },
				notes: '',
				createdAt,
				updatedAt: createdAt
			}
		]
	};
}
