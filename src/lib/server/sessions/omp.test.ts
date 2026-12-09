import { mkdtempSync, mkdirSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	ompAgentDir,
	ompBucketName,
	ompSessionFile,
	ompSessionsDir,
	ompSnapshot,
	readOmpSession
} from './omp';

const SESSION = '01a22f8e-853f-7674-beea-d64afc739956';
const AT = '2026-12-03T07:24:27.588Z';
let root: string;
let repo: string;
let sessions: string;
const env = () =>
	({ HOME: root, PI_CODING_AGENT_DIR: path.join(root, 'agent') }) as NodeJS.ProcessEnv;
const bucket = () => path.join(sessions, ompBucketName(repo, root));

const message = (id: string, parentId: string | null, value: Record<string, unknown>) => ({
	type: 'message',
	id,
	parentId,
	timestamp: AT,
	message: value
});

const write = (file: string, entries: Record<string, unknown>[], cwd = repo) =>
	writeFileSync(
		file,
		[
			JSON.stringify({ type: 'title', v: 1, title: 'Work', source: 'auto' }),
			JSON.stringify({ type: 'session', version: 3, id: SESSION, timestamp: AT, cwd }),
			...entries.map((entry) => JSON.stringify(entry)),
			''
		].join('\n')
	);

beforeEach(() => {
	root = realpathSync(mkdtempSync(path.join(tmpdir(), 'wh-omp-')));
	repo = path.join(root, 'firstmate');
	sessions = path.join(root, 'agent', 'sessions');
	mkdirSync(repo);
	mkdirSync(bucket(), { recursive: true });
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('omp session files', () => {
	it('keeps omp’s own files under ~/.omp/agent/sessions unless overridden', () => {
		const env = { HOME: '/home/captain' } as NodeJS.ProcessEnv;
		expect(ompAgentDir(env)).toBe('/home/captain/.omp/agent');
		expect(ompSessionsDir(env)).toBe('/home/captain/.omp/agent/sessions');
		expect(ompSessionsDir({ ...env, PI_CODING_AGENT_DIR: '/tmp/agent' })).toBe(
			'/tmp/agent/sessions'
		);
		expect(ompSessionsDir({ ...env, PI_CODING_AGENT_SESSION_DIR: '/tmp/sessions' })).toBe(
			'/tmp/sessions'
		);
		expect(ompBucketName('/home/captain/work/app', '/home/captain')).toBe('-work-app');
		expect(ompBucketName('/tmp/app', '/home/captain')).toBe('-tmp-app');
	});

	it('reads the live branch of a Pi v3 session, past omp’s own lines', async () => {
		const file = path.join(bucket(), `${SESSION}.jsonl`);
		write(file, [
			message('u1', null, { role: 'user', content: 'Hello' }),
			message('a1', 'u1', {
				role: 'assistant',
				content: [
					{ type: 'text', text: 'Checking' },
					{ type: 'toolCall', id: 'call1', name: 'bash', arguments: { command: 'ls' } }
				]
			}),
			{
				type: 'custom',
				customType: 'tool_execution_start',
				id: 'c1',
				parentId: 'a1',
				timestamp: AT,
				data: { toolCallId: 'call1', toolName: 'bash' }
			},
			message('t1', 'c1', {
				role: 'toolResult',
				toolCallId: 'call1',
				toolName: 'bash',
				content: [{ type: 'text', text: 'a.txt' }],
				isError: false
			}),
			message('a2', 't1', { role: 'assistant', content: [{ type: 'text', text: 'Done' }] })
		]);
		const snapshot = await readOmpSession(file, repo);
		expect(snapshot?.source).toEqual({ how: 'newest', file, truncated: false });
		expect(snapshot?.records.map((r) => r.type)).toEqual([
			'user',
			'assistant',
			'user',
			'assistant'
		]);
		expect(snapshot?.records[1].message.content).toEqual([
			{ type: 'text', text: 'Checking' },
			{
				type: 'tool_use',
				id: `omp:${SESSION}:call1`,
				name: 'Bash',
				input: { command: 'ls' }
			}
		]);
		expect(snapshot?.records[2].message.content).toEqual([
			{
				type: 'tool_result',
				tool_use_id: `omp:${SESSION}:call1`,
				content: 'a.txt',
				is_error: false
			}
		]);
		expect(snapshot?.records[3].message.content).toEqual([{ type: 'text', text: 'Done' }]);
	});

	it('follows the entry appended last, not an abandoned branch', async () => {
		const file = path.join(bucket(), `${SESSION}.jsonl`);
		write(file, [
			message('u1', null, { role: 'user', content: 'Start' }),
			message('a1', 'u1', { role: 'assistant', content: [{ type: 'text', text: 'Old' }] }),
			message('a2', 'u1', { role: 'assistant', content: [{ type: 'text', text: 'New' }] })
		]);
		const snapshot = await readOmpSession(file, repo);
		const texts = snapshot?.records.map((r) => r.message?.content);
		expect(JSON.stringify(texts)).toContain('New');
		expect(JSON.stringify(texts)).not.toContain('Old');
	});

	it('picks the newest session file that names the checkout', async () => {
		const oursOld = path.join(bucket(), 'old.jsonl');
		const theirs = path.join(bucket(), 'theirs.jsonl');
		const oursNew = path.join(bucket(), 'new.jsonl');
		const other = path.join(root, 'elsewhere');
		mkdirSync(other);
		write(oursOld, [message('u1', null, { role: 'user', content: 'Old' })]);
		write(theirs, [message('u1', null, { role: 'user', content: 'Other' })], other);
		write(oursNew, [message('u1', null, { role: 'user', content: 'New' })]);
		const at = (second: number) => new Date(2026, 11, 3, 7, 0, second);
		utimesSync(oursOld, at(1), at(1));
		utimesSync(theirs, at(3), at(3));
		utimesSync(oursNew, at(2), at(2));
		expect(await ompSessionFile({ firstmateDir: repo, env: env() })).toBe(oursNew);
	});

	it('finds the checkout’s conversation for the chat', async () => {
		const file = path.join(bucket(), `${SESSION}.jsonl`);
		write(file, [message('u1', null, { role: 'user', content: 'Hello' })]);
		const snapshot = await ompSnapshot({ firstmateDir: repo, env: env() });
		expect(snapshot?.source.file).toBe(file);
		expect(snapshot?.records).toHaveLength(1);
	});

	it('says nothing when the checkout has no sessions', async () => {
		expect(await ompSessionFile({ firstmateDir: repo, env: env() })).toBeNull();
		expect(await ompSnapshot({ firstmateDir: repo, env: env() })).toBeNull();
	});

	it('refuses a session whose header names another checkout', async () => {
		const file = path.join(bucket(), `${SESSION}.jsonl`);
		write(
			file,
			[message('u1', null, { role: 'user', content: 'Hello' })],
			path.join(root, 'elsewhere-missing')
		);
		expect(await readOmpSession(file, repo)).toBeNull();
	});
});
