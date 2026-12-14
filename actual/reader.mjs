// One short-lived process per download. The Actual client has process-wide
// state (current file and login), so different family budgets must not share it.
import api from '@actual-app/api';
import { projectPriorities } from './projections.mjs';

process.once('message', async ({ dataDir, serverURL, apiKey, password, id, month }) => {
	let result;
	try {
		const engine = await api.init({ dataDir, serverURL, sessionToken: apiKey, verbose: false });
		await api.downloadBudget(id, { password });
		const priorities = month ? await projectPriorities(engine, month) : [];
		result = { priorities };
	} catch (error) {
		// Avoid returning SDK messages and server responses, which may contain secrets.
		result = { error: error?.code || 'projection' };
	} finally {
		await api.shutdown().catch(() => {});
	}
	process.send(result, () => process.exit(0));
});
