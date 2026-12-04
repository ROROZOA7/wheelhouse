import { describe, expect, it } from 'vitest';
import { approvalMessage } from '$lib/livereview';
import { reviewOpened, reviewReturn } from './livereview.svelte';

/*
 * The Wheelhouse tab a live review was opened from: once the review's result
 * has gone to Firstmate, it goes to the chat, where the review's card is.
 */
const T0 = Date.parse('2026-12-04T10:00:00Z');
const approval = (taskId: string, at: string) => ({
	requestId: `wh-${taskId}`,
	text: approvalMessage({ id: taskId, title: 'Share links' }, 'http://h/', []),
	taskId,
	submittedAt: at
});

describe('back to the chat after a live review', () => {
	it('goes once the review’s result is in, while the tab is still where it was opened', () => {
		reviewOpened('lumen-share', '/tasks/lumen-share', T0);
		expect(reviewReturn([], '/tasks/lumen-share', T0 + 1000)).toBe(false);
		// An older result for the task is not this review's.
		expect(
			reviewReturn([approval('lumen-share', '2026-12-04T09:00:00Z')], '/tasks/lumen-share', T0)
		).toBe(false);
		const now = [approval('lumen-share', '2026-12-04T10:03:00Z')];
		expect(reviewReturn(now, '/tasks/lumen-share', T0 + 200_000)).toBe(true);
		// Once only.
		expect(reviewReturn(now, '/tasks/lumen-share', T0 + 201_000)).toBe(false);
	});

	it('stays where the captain has moved on to, and forgets the review', () => {
		reviewOpened('lumen-plan', '/tasks/lumen-plan', T0);
		const now = [approval('lumen-plan', '2026-12-04T10:03:00Z')];
		expect(reviewReturn(now, '/deck', T0 + 200_000)).toBe(false);
		expect(reviewReturn(now, '/tasks/lumen-plan', T0 + 201_000)).toBe(false);
	});

	it('forgets a review that never sent anything, after a while', () => {
		reviewOpened('lumen-old', '/tasks/lumen-old', T0);
		const later = T0 + 7 * 60 * 60_000;
		expect(reviewReturn([], '/tasks/lumen-old', later)).toBe(false);
		expect(
			reviewReturn(
				[approval('lumen-old', new Date(later).toISOString())],
				'/tasks/lumen-old',
				later
			)
		).toBe(false);
	});
});
