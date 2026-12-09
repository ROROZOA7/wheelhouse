import { open, readdir, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { TranscriptSource } from '../../types';
import { nativeEntryRecords } from './pi';
import type { TranscriptRecord } from './transcript';

/**
 * Reading Oh My Pi's (omp) own session files for the chat. omp is a Pi fork:
 * its session files are Pi v3 (a `session` header and a tree of entries linked
 * by `id`/`parentId`), but it adds lines of its own before the header and
 * between entries (`title`, `custom` tool starts, `compaction`, `model_usage`).
 *
 * A session Wheelhouse did not start has no receipt, so the one for Firstmate's
 * checkout is the newest session file in its project bucket, by modification
 * time. Its live branch is the entry appended last; omp appends every event to
 * the branch in use, including after a compaction, so walking up from that
 * entry reads the conversation the captain sees.
 *
 * Read-only: the files are only ever opened for reading.
 */

/** Read at most this much of a session file: the same bound Pi's reader keeps. */
const SESSION_BYTES = 32 * 1024 * 1024;
/** Bytes read to find the header (omp writes a title line before it). */
const HEADER_BYTES = 64 * 1024;
/** Keep at most this many records, as Pi's reader does. */
const MAX_RECORDS = 6000;

function object(value: unknown): Record<string, unknown> | null {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

/** omp's agent directory: Pi's override when set, else omp's own `~/.omp/agent`. */
export function ompAgentDir(env: NodeJS.ProcessEnv): string {
	return env.PI_CODING_AGENT_DIR || path.join(env.HOME || homedir(), '.omp', 'agent');
}

/** Where omp keeps sessions: its session-dir override, else `<agent dir>/sessions`. */
export function ompSessionsDir(env: NodeJS.ProcessEnv): string {
	return env.PI_CODING_AGENT_SESSION_DIR || path.join(ompAgentDir(env), 'sessions');
}

/** omp's project bucket for a working directory: home-relative when under HOME, else the full path; every character outside [A-Za-z0-9] as `-`. */
export function ompBucketName(cwd: string, home: string): string {
	const rel = path.relative(home, cwd);
	const base = rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? `-${rel}` : cwd;
	return base.replace(/[^A-Za-z0-9]/g, '-');
}

async function readBounded(file: string, limit: number): Promise<string | null> {
	const handle = await open(file, 'r');
	try {
		const size = (await handle.stat()).size;
		if (size > limit) return null;
		const buffer = Buffer.alloc(size);
		let offset = 0;
		while (offset < size) {
			const { bytesRead } = await handle.read(buffer, offset, size - offset, offset);
			if (!bytesRead) break;
			offset += bytesRead;
		}
		return buffer.subarray(0, offset).toString('utf8');
	} finally {
		await handle.close();
	}
}

/** The header a session file starts with, once its title line (if any) is passed. */
async function headerOf(file: string, cwd: string): Promise<{ id: string; cwd: string } | null> {
	let fh;
	try {
		fh = await open(file, 'r');
		const buf = Buffer.alloc(HEADER_BYTES);
		const { bytesRead } = await fh.read(buf, 0, HEADER_BYTES, 0);
		for (const line of buf.subarray(0, bytesRead).toString('utf8').split('\n')) {
			if (!line.trim()) continue;
			let entry: Record<string, unknown> | null;
			try {
				entry = object(JSON.parse(line));
			} catch {
				continue;
			}
			if (!entry || entry.type !== 'session') continue;
			const headerCwd = entry.cwd;
			if (
				entry.version !== 3 ||
				typeof entry.id !== 'string' ||
				typeof headerCwd !== 'string' ||
				(await realpath(headerCwd).catch(() => path.resolve(headerCwd))) !== cwd
			)
				return null;
			return { id: entry.id, cwd: headerCwd };
		}
		return null;
	} catch {
		return null;
	} finally {
		await fh?.close();
	}
}

/**
 * The newest omp session for Firstmate's checkout: the project bucket omp keeps
 * for that working directory, its newest `.jsonl` whose header names it.
 */
export async function ompSessionFile(o: {
	firstmateDir: string;
	env: NodeJS.ProcessEnv;
}): Promise<string | null> {
	const root = ompSessionsDir(o.env);
	const cwd = await realpath(o.firstmateDir).catch(() => path.resolve(o.firstmateDir));
	const literal = path.resolve(o.firstmateDir);
	const home = o.env.HOME || homedir();
	const dirs = [...new Set([cwd, literal])];
	const buckets = [
		...new Set([
			...dirs.map((dir) => path.join(root, ompBucketName(dir, home))),
			// The full path, should a build bucket by it rather than by HOME.
			...dirs.map((dir) => path.join(root, dir.replace(/[^A-Za-z0-9]/g, '-')))
		])
	];
	const dated = new Map<string, number>();
	for (const bucket of buckets) {
		let files: string[];
		try {
			files = (await readdir(bucket)).filter((f) => f.endsWith('.jsonl'));
		} catch {
			continue; // no sessions for this checkout yet
		}
		for (const f of files) {
			const file = path.join(bucket, f);
			try {
				dated.set(file, (await stat(file)).mtimeMs);
			} catch {
				// vanished
			}
		}
	}
	const newest = [...dated].sort((a, b) => b[1] - a[1]);
	for (const [file] of newest) if (await headerOf(file, cwd)) return file;
	return null;
}

/**
 * The conversation of one omp session file, read whole: its live branch, from
 * the entry appended last back to the root. Null when the file is not a Pi v3
 * session of this checkout, is too large, or its graph is broken.
 */
export async function readOmpSession(
	file: string,
	firstmateDir: string
): Promise<{ source: TranscriptSource; records: TranscriptRecord[] } | null> {
	const cwd = await realpath(firstmateDir).catch(() => path.resolve(firstmateDir));
	const text = await readBounded(file, SESSION_BYTES);
	if (text === null) return null;
	const lines = text.split('\n');
	lines.pop(); // omp may still be appending the last line.
	let header: Record<string, unknown> | null = null;
	const entries = new Map<string, Record<string, unknown>>();
	const order: string[] = [];
	try {
		for (const line of lines) {
			if (!line.trim()) continue;
			const entry = object(JSON.parse(line));
			if (!entry) return null;
			if (entry.type === 'session') {
				header = entry;
				continue;
			}
			if (typeof entry.id !== 'string') continue; // title, model_usage and other header lines
			if (!(entry.parentId === null || typeof entry.parentId === 'string') || entries.has(entry.id))
				return null;
			entries.set(entry.id, entry);
			order.push(entry.id);
		}
		if (
			!header ||
			header.version !== 3 ||
			typeof header.id !== 'string' ||
			typeof header.cwd !== 'string'
		)
			return null;
		const headerCwd = header.cwd;
		if ((await realpath(headerCwd).catch(() => path.resolve(headerCwd))) !== cwd) return null;
	} catch {
		return null;
	}
	const leaf = order.at(-1);
	if (!leaf || !header) return null;
	const sessionId = String(header.id);
	const branch: Record<string, unknown>[] = [];
	const seen = new Set<string>();
	let id: string | null = leaf;
	while (id !== null) {
		if (seen.has(id)) return null;
		seen.add(id);
		const entry = entries.get(id);
		if (!entry) return null;
		branch.push(entry);
		id = typeof entry.parentId === 'string' ? entry.parentId : null;
	}
	const records = branch.reverse().flatMap((entry) => nativeEntryRecords(entry, sessionId, 'omp'));
	return {
		source: { how: 'newest', file, truncated: records.length > MAX_RECORDS },
		records: records.slice(-MAX_RECORDS)
	};
}

/** The conversation omp has for Firstmate's checkout, read whole, and the file it came from. */
export async function ompSnapshot(o: {
	firstmateDir: string;
	env: NodeJS.ProcessEnv;
}): Promise<{ source: TranscriptSource; records: TranscriptRecord[] } | null> {
	const file = await ompSessionFile(o);
	return file ? readOmpSession(file, o.firstmateDir) : null;
}
