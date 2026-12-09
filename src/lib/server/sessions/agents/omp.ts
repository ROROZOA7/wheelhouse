import { ompSnapshot } from '../omp';
import type { AgentLaunch, PrimaryAgent } from './types';

/**
 * Oh My Pi (omp): read-only. omp's own session files are Pi v3, but a session
 * Wheelhouse did not start has no receipt to name its exact branch, so its
 * conversation is found from the checkout (sessions/omp.ts) and read whole.
 * Wheelhouse never starts or types into an omp session: it only follows one
 * running in a terminal, and the captain's messages go to Firstmate's inbox.
 */

/** Never used to type into a session: an external omp session is read-only. */
const launch: AgentLaunch = {
	chatReady: false,
	async screen() {
		return { picker: null, menu: null, busy: false };
	},
	async picker() {
		return null;
	}
};

export const omp: PrimaryAgent = {
	id: 'omp',
	externalOnly: true,
	skipPermissionsSetting: false,
	slashCommands: false,
	menuOpen: 'Oh My Pi is waiting for attention. Answer it in its terminal before sending.',
	restartToChat: 'Restart the session in Oh My Pi from Wheelhouse to enable its chat recorder.',

	async start() {
		throw new Error(
			'Oh My Pi runs outside Wheelhouse. Start Firstmate in omp in a terminal; Wheelhouse reads its conversation and sends your messages to its inbox.'
		);
	},

	async recover() {
		return launch;
	},

	chat: {
		kind: 'snapshot',
		external: true,
		read: (ctx) => ompSnapshot({ firstmateDir: ctx.firstmateDir, env: ctx.env })
	}
};
