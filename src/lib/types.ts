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
	actual?: ActualSource;
	// Monthly payments already received on the goal owner's personal account.
	contributions?: LineItem[];
};

export type Tier = {
	id: string;
	label: string;
	goals: Goal[];
	// Older tiers use proportional funding when the available income falls short.
	split?: 'proportional' | 'equal';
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
	// Only the portion to be covered by household income.
	target: number | null;
	funded: number;
	goalAmounts: number[];
	equalizedShares?: Record<string, number>;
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
	contributionsByPerson: Record<string, number>;
	communityTransferByPerson: Record<string, number>;
	communityTotal: number;
	roundingToCommunity: number;
};

export type ActualBudget = {
	id: string; // Actual Sync ID
	name: string;
};

export type ActualSettings = {
	serverURL: string;
	budgets: (ActualBudget & { readOnly?: boolean })[];
};

export type ActualSource = {
	budgetId: string;
	budgetName: string;
	priorities: number[];
	fetchedAt: string | null;
};

export type ActualPreview = {
	budget: ActualBudget;
	month: string;
	fetchedAt: string;
	priorities: { priority: number; amount: number }[];
};
