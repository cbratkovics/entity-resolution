import { describe, expect, it } from 'vitest';
import { evaluate, example, mappings, pair, rule, type Choice, type Context } from './adjudication';
import { appendEvent, appendUndo, exportLedger } from './ledger';
import { snapshotRef } from './receipt';
import { makeCase, makeManifest } from './testdata';

const ctx: Context = {
  ref: snapshotRef(makeManifest()),
  scenario: { kind: 'native', method: 'rules_v1' },
  cases: [
    makeCase(),
    ...['1', '2'].map((prefix) => {
      const id = prefix + makeCase().a_id.slice(1);
      return makeCase({ a_id: id, case_id: id });
    }),
  ],
};
const link: Choice = { action: 'link', b_id: '111', adjudicator: 'third', rationale: 'Checked both records' };
const target = {
  snapshot_id: ctx.ref.snapshot_id,
  scenario_id: 'native:rules_v1',
  method_version: 'rules_v1' as const,
  a_id: makeCase().a_id,
  evidence_ref: { source: 'cases.json' as const, case_id: makeCase().case_id },
};
function vote() {
  return appendEvent([], {
    ...target,
    action: 'accept_candidate',
    b_id: '111',
    reason_code: 'candidate_right_work',
    rationale: null,
  });
}

describe('paired review', () => {
  it('prioritizes conflicts, holds single reviews and never promotes agreement automatically', () => {
    const q = example(ctx);
    expect(q.rows.map((r) => r.status)).toEqual(['disagreement', 'agreement', 'single review']);
    expect(mappings(q).links).toEqual([]);
    expect(() => rule(q, q.rows[2]!, link, ctx)).toThrow();
    expect(() => rule(q, q.rows[0]!, { ...link, adjudicator: 'demo_a' }, ctx)).toThrow();
    expect(() => rule(q, q.rows[0]!, { ...link, rationale: ' ' }, ctx)).toThrow();
    expect(() => rule(q, q.rows[0]!, { ...link, b_id: '999' }, ctx)).toThrow();
  });

  it('requires explicit reopening and preserves audit history through resume', () => {
    const q = example(ctx);
    const linked = rule(q, q.rows[0]!, link, ctx);
    expect(mappings(linked).links[0]?.b_id).toBe('111');
    expect(() => rule(linked, linked.rows[0]!, link, ctx)).toThrow(/Reopen/);
    const open = rule(linked, linked.rows[0]!, { ...link, action: 'reopen', b_id: null }, ctx);
    expect(mappings(open).links).toEqual([]);
    const final = rule(open, open.rows[0]!, { ...link, action: 'no_supported_link', b_id: null }, ctx);
    expect(mappings(final).links).toEqual([]);
    expect(evaluate(JSON.parse(JSON.stringify(final.bundle)), ctx)).toEqual(final);
    expect(q.bundle.rulings).toHaveLength(0);
    final.bundle.rulings[1]!.previous = null;
    expect(() => evaluate(final.bundle, ctx)).toThrow();
  });

  it('separates deferral from acceptance and honors undo', () => {
    const a = exportLedger(ctx.ref, vote());
    const b = appendEvent(vote(), {
      ...target,
      action: 'defer',
      b_id: null,
      reason_code: 'tie_unresolvable',
      rationale: null,
    });
    expect(pair(ctx, 'A', 'B', a, exportLedger(ctx.ref, b)).rows[0]?.status).toBe('disagreement');
    const undone = appendUndo(b, target);
    expect(pair(ctx, 'A', 'B', a, exportLedger(ctx.ref, undone)).rows[0]?.status).toBe('agreement');
    undone[2]!.reverses_event_id = undone[0]!.event_id;
    expect(() => pair(ctx, 'A', 'B', a, exportLedger(ctx.ref, undone))).toThrow(/reversal/);
  });

  it('rejects reused votes, mismatched snapshots, evidence, scenarios and foreign candidates', () => {
    const a = exportLedger(ctx.ref, vote());
    expect(() => pair(ctx, 'one', 'two', a, a)).toThrow(/Shared/);
    const b = exportLedger(ctx.ref, vote());
    expect(() => pair(ctx, 'one', 'ONE', a, b)).toThrow(/distinct/);
    for (const patch of [
      { snapshot_id: 'elsewhere' },
      { method_version: 'exact_v1' },
      { b_id: '999' },
      { scenario_id: 'native:exact_v1' },
      { evidence_ref: { source: 'cases.json', case_id: 'wrong' } },
    ]) {
      expect(() => pair(ctx, 'one', 'two', a, { ...b, events: [{ ...b.events[0], ...patch }] })).toThrow();
    }
    b.snapshot.analytical_digest = 'e'.repeat(64);
    expect(() => pair(ctx, 'one', 'two', a, b)).toThrow(/digest/);
  });
});
