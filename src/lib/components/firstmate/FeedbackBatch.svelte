<script lang="ts">
	/**
	 * A feedback list the captain sent from a task's Preview tab, or from a
	 * plugin with the feedback capability, in the chat: the captain's own card,
	 * addressed to Firstmate, with each line and what it points at, whether
	 * Firstmate has seen it, what came of it on the task (the run that took it
	 * up, with a link to it), and its reply (lib/chat/batches.ts).
	 *
	 * A live review's result shows as the review summed up instead, as Live
	 * mode's briefing does when a call ends: what was reviewed, the verdict,
	 * how long it ran and what was said and done, the points for the worker
	 * (or the notes taken with an approval), and the way back to the preview
	 * and to the session's record.
	 */
	import {
		ArrowRight,
		Check,
		CircleCheck,
		CircleX,
		FileText,
		LoaderCircle,
		MonitorPlay,
		Puzzle,
		Wrench
	} from '@lucide/svelte';
	import { actedOn, type ChatBatch } from '$lib/chat/batches';
	import { plural } from '$lib/livereview';
	import { SEVERITY } from '$lib/components/wh/livereview/kinds';
	import type { TaskRuns } from '$lib/types';

	let {
		batch,
		project = null,
		runs = null
	}: { batch: ChatBatch; project?: string | null; runs?: TaskRuns | null } = $props();

	const time = (at: string) =>
		new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	const waiting = $derived(!batch.failed && !batch.seen && batch.status !== 'Sent to Firstmate');
	const from = $derived(batch.batch.plugin);
	const label = $derived(
		from ? `${from.name} feedback` : batch.batch.live ? 'live review' : 'preview feedback'
	);
	const acted = $derived(actedOn(batch.id, runs));
	const taskHref = $derived(`/tasks/${encodeURIComponent(batch.batch.taskId)}`);
	const review = $derived(batch.review);
	/** The points shown; the rest are counted. */
	const SHOWN = 5;
	const said = $derived(
		review && review.remarks !== null
			? [
					plural(review.remarks, 'remark'),
					plural(review.clicks ?? 0, 'click'),
					plural(review.pages ?? 0, 'page'),
					...(review.errors ? [`${plural(review.errors, 'error')} seen`] : []),
					...(review.openQuestions ? [plural(review.openQuestions, 'open question')] : [])
				].join(' · ')
			: null
	);
</script>

{#snippet progress()}
	<p
		class="mt-2.5 flex items-center gap-1.5 text-xs {batch.failed
			? 'text-danger'
			: 'text-muted-foreground'}"
		role="status"
	>
		{#if batch.failed}<CircleX class="size-3.5" aria-hidden="true" />{:else if waiting}<LoaderCircle
				class="size-3 animate-spin"
				aria-hidden="true"
			/>{:else}<CircleCheck class="size-3.5 text-success" aria-hidden="true" />{/if}{batch.status}
	</p>
	{#if acted}
		<p class="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground" data-feedback-acted>
			<ArrowRight class="size-3.5 text-sea" aria-hidden="true" />
			<a href={taskHref} class="text-sea hover:underline"
				>{acted.addressed
					? `Addressed by the worker in run ${acted.run}`
					: `With the worker · run ${acted.run}`}</a
			>
		</p>
	{/if}
	{#if batch.reply}
		<p class="mt-2 rounded-md bg-muted px-3 py-2 text-sm leading-relaxed whitespace-pre-line">
			<span class="font-medium">Firstmate:</span>
			{batch.reply}
		</p>
	{/if}
{/snippet}

<article
	class="msg msg-captain"
	aria-label="Your {label}, {time(batch.at)}"
	data-feedback-batch
	data-live-review={review?.verdict}
>
	<span class="captain-avatar">C</span>
	<div class="min-w-0 flex-1">
		<header class="msg-head">
			<span class="msg-name">You</span><time datetime={batch.at}>{time(batch.at)}</time>
		</header>
		{#if review}
			<div
				class="w-full max-w-[min(100%,40rem)] overflow-hidden rounded-xl border border-sea/45 bg-card text-left"
			>
				<div
					class="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-sea/25 bg-sea/10 px-4 py-2.5 text-sm font-semibold text-sea"
				>
					<MonitorPlay class="size-4" aria-hidden="true" />To Firstmate · live review
					{#if project}
						<span
							class="rounded-sm border border-sea/30 px-1.5 text-[0.95rem] leading-[1.15rem] font-semibold tracking-[0.08em] text-muted-foreground [font-variant-caps:all-small-caps]"
							>{project}</span
						>
					{/if}
					{#if review.duration}<span class="ml-auto font-mono text-[0.7rem] font-normal"
							>{review.duration}</span
						>{/if}
				</div>
				<div class="px-4 py-3">
					<p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
						{#if review.verdict === 'approved'}<b
								class="inline-flex items-center gap-1 font-semibold text-teal"
								data-live-review-verdict><Check class="size-4" aria-hidden="true" />Approved</b
							>{:else}<b
								class="inline-flex items-center gap-1 font-semibold text-brass"
								data-live-review-verdict
								><Wrench class="size-3.5" aria-hidden="true" />Changes requested</b
							>{/if}
					</p>
					<a href="{taskHref}?tab=preview" class="mt-0.5 block text-sm font-medium hover:underline"
						>{review.title}</a
					>
					{#if said}<p class="mt-1 text-xs text-muted-foreground" data-live-review-said>
							{said}
						</p>{/if}
					{#if review.summary}
						<p class="mt-2 font-reading text-[0.95rem] leading-relaxed text-ink">
							{review.summary}
						</p>
					{/if}
					{#if review.points.length}
						{#if review.verdict === 'approved'}
							<p class="mt-2.5 text-xs font-medium text-muted-foreground">
								Notes you took (not blocking)
							</p>
						{/if}
						<ol class="mt-1.5 space-y-1.5 text-sm leading-snug" data-live-review-points>
							{#each review.points.slice(0, SHOWN) as p, i (i)}
								<li class="flex gap-2">
									{#if p.severity}<span
											class="mt-px shrink-0 self-start rounded border px-1.5 font-mono text-[10px] leading-[1.1rem] tracking-[0.08em] whitespace-nowrap uppercase {p.severity ===
											'must'
												? 'border-danger/40 text-danger'
												: 'text-muted-foreground'}">{SEVERITY[p.severity]}</span
										>{:else}<span class="mt-px shrink-0 text-muted-foreground">–</span>{/if}
									<span class="line-clamp-2 min-w-0">{p.text}</span>
								</li>
							{/each}
						</ol>
						{#if review.points.length > SHOWN}
							<p class="mt-1 text-xs text-muted-foreground">
								and {plural(review.points.length - SHOWN, 'more point')}
							</p>
						{/if}
					{/if}
					<p
						class="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"
						data-live-review-links
					>
						<a
							href="{taskHref}?tab=preview"
							class="inline-flex items-center gap-1 font-medium text-sea hover:underline"
							><MonitorPlay class="size-3.5" aria-hidden="true" />Open the preview</a
						>
						{#if review.session}
							<span
								class="inline-flex min-w-0 items-center gap-1 text-muted-foreground"
								title={review.session}
								data-live-review-session
								><FileText class="size-3.5 shrink-0" aria-hidden="true" /><span
									class="shrink-0 whitespace-nowrap">Session kept in</span
								>
								<span class="truncate font-mono">{review.session}</span></span
							>
						{/if}
					</p>
					{@render progress()}
				</div>
			</div>
		{:else}
			<div
				class="w-full max-w-[34rem] rounded-lg border border-l-[3px] border-l-sea bg-card px-4 py-3 text-left"
			>
				<header class="flex flex-wrap items-center gap-x-2 gap-y-1">
					<span
						class="flex items-center gap-1 rounded bg-sea/10 px-1.5 text-xs leading-[1.15rem] font-medium text-sea"
						>{#if from}<Puzzle class="size-3" aria-hidden="true" />{:else}<MonitorPlay
								class="size-3"
								aria-hidden="true"
							/>{/if}To Firstmate · {label}</span
					>
					{#if project}
						<span
							class="rounded-sm border px-1.5 text-[0.95rem] leading-[1.15rem] font-semibold tracking-[0.08em] text-muted-foreground [font-variant-caps:all-small-caps]"
							>{project}</span
						>
					{/if}
				</header>
				<a
					href="{taskHref}{from ? '' : '?tab=preview'}"
					class="mt-1.5 block text-sm font-medium hover:underline">{batch.batch.title}</a
				>
				{#if from?.subject}
					<p class="mt-0.5 text-xs text-muted-foreground">About {from.subject}</p>
				{/if}
				<ol class="mt-2 list-decimal space-y-1.5 pl-5 text-sm leading-snug">
					{#each batch.batch.items as it, i (i)}
						<li>
							{it.text}
							{#if it.points}<span class="mt-0.5 block text-xs text-muted-foreground"
									>Points at {it.points}</span
								>{/if}
						</li>
					{/each}
				</ol>
				{@render progress()}
			</div>
		{/if}
	</div>
</article>
