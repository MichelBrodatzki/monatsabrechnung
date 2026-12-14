export type StatementStatus = 'draft' | 'final';

export type Person = {
	id: string;
	name: string;
	active: boolean;
	createdAt: string;
};

export type LineItem = {
	id: string;
	label: string;
	amount: number;
};

export type Recipient = 'community' | 'equal' | 'equalize' | `person:${string}`;

export type Goal = {
	label: string;
	recipient: Recipient;
	// In cents. Only a single goal in the last tier can take the remainder.
	amount: number | null;
};

export type Tier = {
	id: string;
	label: string;
	goals: Goal[];
};

export type Statement = {
	id: string;
	month: string;
	status: StatementStatus;
	specialIncomes: LineItem[];
	tiers: Tier[];
	personIds: string[];
	personNames: Record<string, string>;
	incomeByPerson: Record<string, number>;
	notes: string;
	createdAt: string;
	updatedAt: string;
};

export type HouseholdState = {
	version: 2;
	persons: Person[];
	statements: Statement[];
};

export type TierAllocation = {
	target: number | null;
	funded: number;
	goalAmounts: number[];
};

export type CalculationResult = {
	totalIncome: number;
	specialIncomeTotal: number;
	tiers: TierAllocation[];
	fixedTargetTotal: number;
	shortfall: number;
	unallocated: number;
	distributedTotal: number;
	personalTotalByPerson: Record<string, number>;
	communityTransferByPerson: Record<string, number>;
	communityTotal: number;
	roundingToCommunity: number;
};
