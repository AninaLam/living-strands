// Strands: prospective memory for an agent.
//
// A strand is one intention to come back to something later: a promise, a
// worry, a want, or a follow-up. It is tied with a line of text and an
// optional due time, kept in an append-only checksummed journal, and settled
// with a reason when it is done.
//
// When a strand comes due, the library does not act. It hands the strand to
// the host agent as a "knock", and the host decides whether and how to answer.

import crypto from 'node:crypto';
import { Journal } from './journal.mjs';
import { deriveTiming, parseWhen, KIND_PREFIX } from './time.mjs';

export const KINDS = Object.freeze(['promise', 'worry', 'want', 'follow-up']);
export const DEFAULT_PATH = './strands.jsonl';
export const EVENT_VERSION = 1;

// A strand stores the intention, never the words to say. Words are composed
// later, from whatever is true at that moment.
const FROZEN_MESSAGE_FIELDS = ['message', 'draft', 'outbound', 'body', 'composedMessage'];

const normalize = (text) => String(text).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

function isDue(strand, now, includeKnocked = false) {
  return strand?.status === 'open' && strand.dueAt && Date.parse(strand.dueAt) <= +now
    && (includeKnocked || !strand.knockedAt);
}

function toDate(value, label) {
  if (value == null) return null;
  if (value instanceof Date) {
    if (Number.isNaN(+value)) throw new Error(`${label} is an invalid Date`);
    return new Date(+value);
  }
  if (typeof value === 'number') return new Date(value);
  const d = parseWhen(value);
  if (!d) throw new Error(`${label} "${value}" is not a time I can read (use 2026-05-04T09:00, local, or an ISO time with an offset)`);
  return d;
}

function normalizeKind(kind) {
  const k = String(kind).toLowerCase().replace(/^followup$/, 'follow-up');
  if (!KINDS.includes(k)) throw new Error(`kind must be one of: ${KINDS.join(', ')}`);
  return k;
}

export class Strands {
  constructor({ path = process.env.STRANDS_FILE || DEFAULT_PATH, now = () => new Date() } = {}) {
    this.journal = new Journal(path);
    this.path = this.journal.file;
    this.now = now;
    this._watchers = new Set();
  }

  // ---------- reading ----------

  // Fold the journal into the current state of every strand. Throws a
  // JournalIntegrityError if any line is damaged: a damaged journal must never
  // look like a journal with fewer open strands.
  _fold() {
    const strands = new Map();
    for (const ev of this.journal.readStrict()) {
      if (ev.ev === 'tied') {
        if (!strands.has(ev.id)) strands.set(ev.id, { ...ev.strand, history: [{ at: ev.ts, event: 'tied' }] });
        continue;
      }
      const s = strands.get(ev.id);
      if (!s) continue;
      if (s.status === 'settled') continue; // settled is final
      if (ev.ev === 'knocked') {
        s.knockedAt = ev.ts;
        s.knocks = (s.knocks || 0) + 1;
        s.history.push({ at: ev.ts, event: 'knocked' });
      } else if (ev.ev === 'snoozed') {
        s.dueAt = ev.dueAt;
        s.knockedAt = null;
        s.history.push({ at: ev.ts, event: 'snoozed', dueAt: ev.dueAt, reason: ev.reason });
      } else if (ev.ev === 'settled') {
        s.status = 'settled';
        s.settledAt = ev.ts;
        s.settleReason = ev.reason;
        s.history.push({ at: ev.ts, event: 'settled', reason: ev.reason });
      }
    }
    return strands;
  }

  verify() {
    const { events, problems } = this.journal.read();
    return { ok: problems.length === 0, events: events.length, problems };
  }

  get(id) {
    return this._fold().get(id) || null;
  }

  // status: 'open' (default), 'settled', or 'all'
  list({ status = 'open', kind = null } = {}) {
    return [...this._fold().values()]
      .filter((s) => status === 'all' || s.status === status)
      .filter((s) => !kind || s.kind === kind)
      .sort((a, b) => (a.dueAt || '￿').localeCompare(b.dueAt || '￿') || a.tiedAt.localeCompare(b.tiedAt));
  }

  // Open strands whose due time has arrived. By default a strand that has
  // already knocked is left out until it is snoozed or settled, so a want never
  // hammers the door; pass { includeKnocked: true } to see them anyway.
  due({ now = this.now(), includeKnocked = false } = {}) {
    return this.list({ status: 'open' }).filter(s => isDue(s, now, includeKnocked));
  }

  // id or a unique prefix of one
  resolve(ref, { openOnly = true } = {}) {
    if (!ref) throw new Error('no strand id given');
    const all = [...this._fold().values()];
    const exact = all.find((s) => s.id === ref);
    let matches = exact ? [exact] : all.filter((s) => s.id.startsWith(ref));
    if (!matches.length) throw new Error(`unknown strand: "${ref}"`);
    if (openOnly && matches.length > 1) {
      const open = matches.filter((s) => s.status === 'open');
      if (open.length === 1) matches = open;
    }
    if (matches.length > 1) throw new Error(`ambiguous: "${ref}" matches ${matches.length} strands`);
    const strand = matches[0];
    if (openOnly && strand.status !== 'open') throw new Error(`already ${strand.status}: ${strand.id}`);
    return strand;
  }

  // ---------- writing ----------

  // tie("tomorrow at 18:00 — ask how the interview went")
  // tie("ask how the interview went", { kind: 'follow-up', due: someDate })
  // tie({ text, kind, due, context })
  tie(input, options = {}) {
    return this._tie(input, options);
  }

  _tie(input, options, replacingId = null) {
    const { strand, existing } = this._build(input, options, replacingId);
    if (existing) return { ...existing, absorbed: true };
    this.journal.append({ v: EVENT_VERSION, ev: 'tied', id: strand.id, ts: strand.tiedAt, strand });
    return { ...strand, history: [{ at: strand.tiedAt, event: 'tied' }], absorbed: false };
  }

  // What tie() would produce, without writing anything.
  preview(input, options = {}) {
    const { strand, existing } = this._build(input, options);
    return existing ? { ...existing, absorbed: true } : { ...strand, absorbed: false };
  }

  _build(input, options, replacingId = null) {
    const opts = typeof input === 'string' ? { ...options, text: input } : { ...input, ...options };
    for (const field of FROZEN_MESSAGE_FIELDS) {
      if (Object.hasOwn(opts, field)) {
        throw new Error(`"${field}" is not accepted: a strand holds the intention, not a message written in advance`);
      }
    }
    let text = String(opts.text ?? '').trim();
    if (!text) throw new Error('a strand needs some text: what is there to come back to?');

    let kind = opts.kind;
    const prefix = text.match(KIND_PREFIX);
    if (prefix) {
      kind = kind || prefix[1];
      text = text.replace(KIND_PREFIX, '').trim();
    }
    kind = normalizeKind(kind || 'follow-up');

    const now = this.now();
    const due = toDate(opts.due, 'due');
    const { dueAt, horizonAt } = deriveTiming(text, { due, now });

    // Tying the same open intention twice returns the first one.
    const key = normalize(text);
    const existing = this.list({ status: 'open' }).find((s) =>
      s.id !== replacingId && s.key === key && s.kind === kind);
    if (existing) return { existing };

    const tiedAt = now.toISOString();
    const strand = {
      v: EVENT_VERSION,
      id: `s-${(+now).toString(36)}-${crypto.randomBytes(4).toString('hex')}`,
      kind,
      text,
      key,
      status: 'open',
      tiedAt,
      dueAt: dueAt ? dueAt.toISOString() : null,
      horizonAt: horizonAt ? horizonAt.toISOString() : null,
      context: opts.context ?? null,
      knockedAt: null,
    };
    return { strand };
  }

  settle(ref, reason) {
    if (!reason || !String(reason).trim()) throw new Error('settling a strand needs a reason');
    const strand = this.resolve(ref);
    this.journal.append({ v: EVENT_VERSION, ev: 'settled', id: strand.id, ts: this.now().toISOString(), reason: String(reason).trim() });
    return this.get(strand.id);
  }

  // Move a strand's due time (and let it knock again when that time comes).
  // `until` is a Date, a number of milliseconds from now, or a time string.
  snooze(ref, until, reason = 'snoozed') {
    const strand = this.resolve(ref);
    const now = this.now();
    const dueAt = typeof until === 'number' ? new Date(+now + until) : toDate(until, 'until');
    if (!dueAt) throw new Error('snooze needs a time');
    this.journal.append({ v: EVENT_VERSION, ev: 'snoozed', id: strand.id, ts: now.toISOString(), dueAt: dueAt.toISOString(), reason });
    return this.get(strand.id);
  }

  // Replace one strand with a new one: the old is settled with a pointer to the new.
  supersede(ref, input, options = {}) {
    const old = this.resolve(ref);
    // A replacement may keep the original words while changing the date.
    // Never absorb it into the very strand we are about to settle.
    const next = this._tie(input, options, old.id);
    this.settle(old.id, options.reason || `superseded by ${next.id}`);
    return next;
  }

  _markKnocked(id) {
    this.journal.append({ v: EVENT_VERSION, ev: 'knocked', id, ts: this.now().toISOString() });
  }

  // ---------- the knock ----------

  // One pass: every due strand that has not knocked yet is handed to each
  // registered callback. A knock is recorded only after the callbacks finish
  // without throwing, so a host that fails to handle one will see it again.
  async check({ now = this.now() } = {}) {
    const knocked = [];
    if (!this._watchers.size || this._checking) return knocked; // one pass at a time, so nothing knocks twice
    this._checking = true;
    try {
      await this._checkOnce(now, knocked);
    } finally {
      this._checking = false;
    }
    return knocked;
  }

  async _checkOnce(now, knocked) {
    for (const { id } of this.due({ now })) {
      if (!this._watchers.size) break;
      // Earlier callbacks can resolve or reschedule other items in this batch.
      const strand = this.get(id);
      if (!isDue(strand, now)) continue;
      const historyLength = strand.history.length;
      const knock = this._knockFor(strand, now);
      try {
        for (const watcher of this._watchers) await watcher.callback(knock);
        // A host can also snooze directly on the store. Respect either API.
        const current = this.get(id);
        if (current?.status === 'open' && current.history.length === historyLength) this._markKnocked(id);
        knocked.push(id);
      } catch (error) {
        for (const watcher of this._watchers) watcher.onError?.(error, knock);
      }
    }
    return knocked;
  }

  _knockFor(strand, now) {
    const self = this;
    const state = { snoozed: false };
    const lateByMs = Math.max(0, +now - Date.parse(strand.dueAt));
    return Object.freeze({
      strand,
      id: strand.id,
      kind: strand.kind,
      text: strand.text,
      context: strand.context,
      tiedAt: strand.tiedAt,
      dueAt: strand.dueAt,
      lateByMs,
      pastHorizon: Boolean(strand.horizonAt && +now > Date.parse(strand.horizonAt)),
      settle(reason) { return self.settle(strand.id, reason); },
      snooze(until, reason) { state.snoozed = true; return self.snooze(strand.id, until, reason); },
      get snoozed() { return state.snoozed; },
    });
  }

  // Register a callback for due strands. The library never sends anything;
  // the callback is where the host agent decides how (and whether) to come back.
  // Returns a function that stops watching.
  //
  //   const stop = strands.whenDue(async (knock) => { ... }, { intervalMs: 60_000 });
  whenDue(callback, { intervalMs = 60_000, onError = null, immediate = true, unref = true } = {}) {
    if (typeof callback !== 'function') throw new Error('whenDue needs a callback');
    const watcher = { callback, onError };
    this._watchers.add(watcher);
    let timer = null;
    const tick = () => this.check().catch((error) => onError?.(error, null));
    if (intervalMs > 0) {
      timer = setInterval(tick, intervalMs);
      if (unref && typeof timer.unref === 'function') timer.unref();
    }
    if (immediate) queueMicrotask(tick);
    return () => {
      this._watchers.delete(watcher);
      if (timer) clearInterval(timer);
    };
  }
}
