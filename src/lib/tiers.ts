import type { Goal, Recipient, Tier } from './types';

export function personRecipient(id: string): Recipient {
	return `person:${id}`;
}

export function isRemainder(tier: Tier): boolean {
	return tier.goals[0].amount === null;
}

// Keep the remainder pinned, including when a fixed tier is added or converted.
export function saveTier(tiers: Tier[], tier: Tier): Tier[] {
	const index = tiers.findIndex((entry) => entry.id === tier.id);
	const others = tiers.filter((entry) => entry.id !== tier.id);
	const remainderIndex = others.findIndex(isRemainder);
	if (isRemainder(tier)) {
		if (remainderIndex !== -1) throw new Error('Es gibt bereits eine Reststufe.');
		others.push(tier);
	} else {
		const insertAt = index !== -1 ? index : remainderIndex;
		others.splice(insertAt === -1 ? others.length : insertAt, 0, tier);
	}
	return others;
}

export function moveTier(tiers: Tier[], index: number, direction: -1 | 1): Tier[] {
	const next = index + direction;
	if (!tiers[index] || !tiers[next] || isRemainder(tiers[index]) || isRemainder(tiers[next])) {
		return tiers;
	}
	const reordered = [...tiers];
	[reordered[index], reordered[next]] = [reordered[next], reordered[index]];
	return reordered;
}

// A new month must be independent of its source, including nested goal objects.
export function tiersForPeople(tiers: Tier[], personIds: string[]): Tier[] {
	const recipients = new Set(personIds.map(personRecipient));
	return tiers
		.map((tier) => ({
			...tier,
			goals: tier.goals
				.filter(({ recipient }) => !recipient.startsWith('person:') || recipients.has(recipient))
				.map((goal) => ({
					...goal,
					...(goal.actual && { actual: { ...goal.actual, priorities: [...goal.actual.priorities] } })
				}))
		}))
		.filter((tier) => tier.goals.length > 0);
}

export function exampleTiers(personIds: string[], withAmounts = false): Tier[] {
	const goal = (recipient: Recipient, cents: number): Goal => ({
		label: '',
		recipient,
		amount: withAmounts ? cents : 0
	});

	return [
		{ id: 'shared-needs', label: 'Gemeinsame Fixkosten', goals: [goal('community', 250000)] },
		{
			id: 'personal-needs',
			label: 'Persönliche Fixkosten',
			goals: personIds.map((id, i) => goal(personRecipient(id), i === 0 ? 133700 : 674200))
		},
		{ id: 'shared-wants', label: 'Gemeinsame Wünsche', goals: [goal('community', 12000)] },
		{ id: 'personal-wants', label: 'Persönliche Wünsche', goals: [goal('equal', 20000)] },
		{ id: 'etfs', label: 'ETFs', goals: [goal('community', 40000)] },
		{
			id: 'reserve',
			label: 'Rücklage',
			goals: [{ label: '', recipient: 'community', amount: null }]
		}
	];
}
