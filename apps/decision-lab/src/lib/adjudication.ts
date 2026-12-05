import {
  A_ID,
  B_ID,
  EVENT_ID,
  reviewEventsV,
  SCENARIO_ID,
  type LabCase,
  type ReviewEvent,
  type SnapshotRef,
} from './contracts';
import { appendEvent, checkLedger, effectiveState, exportLedger, liveEvents, newEventId } from './ledger';
import { scenarioId, type RealScenario } from './scenario';
import { arr, enumOf, int, lit, nullable, obj, str } from './validate';

const alias = str({ pattern: /^[A-Za-z0-9_-]{1,32}$/ });
const rulingV = obj({
  id: str({ pattern: EVENT_ID }),
  seq: int({ min: 1 }),
  a_id: str({ pattern: A_ID }),
  adjudicator: alias,
  at_utc: str({ maxLength: 40 }),
  rationale: str({ maxLength: 2000, minLength: 1 }),
  action: enumOf(['link', 'no_supported_link', 'defer', 'reopen'] as const),
  b_id: nullable(str({ pattern: B_ID })),
  previous: nullable(str({ pattern: EVENT_ID })),
  left_event: str({ pattern: EVENT_ID }),
  right_event: str({ pattern: EVENT_ID }),
});
const reviewerV = obj({ reviewer: alias, ledger: reviewEventsV });
const bundleV = obj({
  adjudication_version: lit('1.0'),
  scenario_id: str({ pattern: SCENARIO_ID }),
  source: enumOf(['simulation', 'review_exports'] as const),
  left: reviewerV,
  right: reviewerV,
  rulings: arr(rulingV, { max: 5000 }),
});
export type Bundle = ReturnType<typeof bundleV>;
type Ruling = ReturnType<typeof rulingV>;
export type Choice = Pick<Ruling, 'action' | 'b_id' | 'adjudicator' | 'rationale'>;
export interface Context {
  ref: SnapshotRef;
  scenario: RealScenario;
  cases: LabCase[];
}

export function candidates(c: LabCase) {
  const ids = new Set(c.evidence.flatMap((r) => (r.exported ? [r.b_id] : [])));
  if (c.labels.state === 'verified_local') c.labels.truth_b_ids.forEach((id) => ids.add(id));
  return [...ids];
}

function reviewSide(side: Bundle['left'], ctx: Context, seen: Set<string>) {
  const { snapshot, events } = side.ledger;
  if (Object.entries(ctx.ref).some(([k, v]) => snapshot[k as keyof SnapshotRef] !== v))
    throw Error('Review snapshot or digest differs from this Lab.');
  const problem = checkLedger(events);
  if (problem) throw Error(problem);
  const grouped = new Map<string, ReviewEvent[]>();
  const cases = new Map(ctx.cases.map((c) => [c.a_id, c]));
  for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
    if (seen.has(e.event_id)) throw Error('Shared event IDs. Use independently recorded ledgers.');
    seen.add(e.event_id);
    const c = cases.get(e.a_id);
    if (
      !c ||
      e.snapshot_id !== snapshot.snapshot_id ||
      e.scenario_id !== scenarioId(ctx.scenario) ||
      e.method_version !== ctx.scenario.method ||
      e.evidence_ref.source !== 'cases.json' ||
      e.evidence_ref.case_id !== c.case_id ||
      !Number.isFinite(Date.parse(e.occurred_at_utc))
    )
      throw Error('Review does not match the selected case, snapshot or scenario.');
    const needsB = e.action === 'accept_candidate' || e.action === 'reject_candidate';
    if (needsB ? !e.b_id || !candidates(c).includes(e.b_id) : e.b_id !== null)
      throw Error('Invalid candidate for this case or action.');
    const prior = grouped.get(c.a_id) ?? [];
    const state = effectiveState(prior, e.scenario_id, e.a_id);
    const supersedes =
      e.action === 'accept_candidate' || (e.action === 'reject_candidate' && e.b_id === state.accepted_b)
        ? state.accepted_event_id
        : null;
    if (
      e.supersedes_event_id !== supersedes ||
      (e.action === 'undo'
        ? !state.last_event_id || e.reverses_event_id !== state.last_event_id
        : e.reverses_event_id !== null)
    )
      throw Error('Invalid reversal or supersession in review history.');
    prior.push(e);
    grouped.set(c.a_id, prior);
  }
  return grouped;
}

function opinion(events: ReviewEvent[], scenario: string, a: string) {
  const live = liveEvents(events, scenario, a);
  const last = live.at(-1);
  if (!last) return null;
  const state = effectiveState(live, scenario, a);
  // A deferral after acceptance must not silently endorse the earlier link.
  const position = state.deferred
    ? 'deferred'
    : state.accepted_b
      ? 'link ' + state.accepted_b
      : 'rejected ' + state.rejected_b.join(', ');
  return { last, position, live };
}

export function evaluate(input: unknown, ctx: Context) {
  const bundle = bundleV(input, 'adjudication');
  const { scenario_id: scenario, left, right } = bundle;
  if (scenario !== scenarioId(ctx.scenario)) throw Error('Select the matching scenario before loading this file.');
  const names = [left.reviewer.toLowerCase(), right.reviewer.toLowerCase()];
  if (names[0] === names[1]) throw Error('Use distinct reviewer aliases.');
  const seen = new Set<string>();
  const l = reviewSide(left, ctx, seen);
  const r = reviewSide(right, ctx, seen);
  const rows = ctx.cases.flatMap((c) => {
    const a = opinion(l.get(c.a_id) ?? [], scenario, c.a_id);
    const b = opinion(r.get(c.a_id) ?? [], scenario, c.a_id);
    if (!a && !b) return [];
    const status =
      !a || !b
        ? 'single review'
        : a.position !== b.position
          ? 'disagreement'
          : a.position === 'deferred'
            ? 'both deferred'
            : 'agreement';
    return [{ c, a, b, status, history: [] as Ruling[] }];
  });
  if (!rows.length || !l.size || !r.size) throw Error('Both files need case reviews in this scenario.');
  const index = new Map(rows.map((row) => [row.c.a_id, row]));
  bundle.rulings.forEach((v, i) => {
    const row = index.get(v.a_id);
    const prev = row?.history.at(-1);
    if (
      !row?.a ||
      !row.b ||
      row.a.last.event_id !== v.left_event ||
      row.b.last.event_id !== v.right_event ||
      v.seq !== i + 1 ||
      seen.has(v.id) ||
      v.previous !== (prev?.id ?? null) ||
      !v.rationale.trim() ||
      !Number.isFinite(Date.parse(v.at_utc)) ||
      names.includes(v.adjudicator.toLowerCase())
    )
      throw Error('Check ruling history, independent adjudicator alias and rationale.');
    if (v.action === 'link' ? !v.b_id || !candidates(row.c).includes(v.b_id) : v.b_id !== null)
      throw Error('Choose a candidate from this case.');
    if ((v.action === 'reopen') !== (!!prev && prev.action !== 'reopen'))
      throw Error('Reopen a prior ruling before replacing it.');
    seen.add(v.id);
    row.history.push(v);
  });
  const order = ['disagreement', 'both deferred', 'agreement', 'single review'];
  rows.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.c.a_id.localeCompare(b.c.a_id));
  return { bundle, rows };
}
export type Queue = ReturnType<typeof evaluate>;
export type Row = Queue['rows'][number];

export function rule(queue: Queue, row: Row, choice: Choice, ctx: Context) {
  const { bundle } = queue;
  const event = {
    ...choice,
    id: newEventId(),
    seq: bundle.rulings.length + 1,
    a_id: row.c.a_id,
    at_utc: new Date().toISOString(),
    previous: row.history.at(-1)?.id ?? null,
    left_event: row.a?.last.event_id,
    right_event: row.b?.last.event_id,
  };
  return evaluate({ ...bundle, rulings: [...bundle.rulings, event] }, ctx);
}

export function pair(ctx: Context, left: string, right: string, first: unknown, second: unknown) {
  const scenario = scenarioId(ctx.scenario);
  function selected(raw: unknown) {
    const ledger = reviewEventsV(raw, 'review events');
    const problem = checkLedger(ledger.events);
    if (problem) throw Error(problem);
    const events = ledger.events
      .filter((e) => e.scenario_id === scenario)
      .sort((a, b) => a.seq - b.seq)
      .map((e, i) => ({ ...e, seq: i + 1 }));
    return { ...ledger, events };
  }
  return evaluate(
    {
      adjudication_version: '1.0',
      source: 'review_exports',
      scenario_id: scenario,
      left: { reviewer: left, ledger: selected(first) },
      right: { reviewer: right, ledger: selected(second) },
      rulings: [],
    },
    ctx,
  );
}

export function example(ctx: Context) {
  const items = ctx.cases.filter((c) => candidates(c).length > 1).slice(0, 3);
  if (!items.length) throw Error('No multi-candidate cases in this snapshot.');
  const side = (right: boolean) => {
    let events: ReviewEvent[] = [];
    items.forEach((c, i) => {
      if (i === 2 && right) return;
      const other = i === 0 && right;
      events = appendEvent(events, {
        scenario_id: scenarioId(ctx.scenario),
        snapshot_id: ctx.ref.snapshot_id,
        a_id: c.a_id,
        method_version: ctx.scenario.method,
        action: 'accept_candidate',
        b_id: candidates(c)[other ? 1 : 0]!,
        reason_code: 'candidate_right_work',
        rationale: 'Simulated choice for workflow demonstration.',
        evidence_ref: { source: 'cases.json', case_id: c.case_id },
      });
    });
    return exportLedger(ctx.ref, events);
  };
  const q = pair(ctx, 'Demo_A', 'Demo_B', side(false), side(true));
  return evaluate({ ...q.bundle, source: 'simulation' }, ctx);
}

export function mappings({ bundle, rows }: Queue) {
  return {
    snapshot: bundle.left.ledger.snapshot,
    scenario_id: bundle.scenario_id,
    source: bundle.source,
    purpose: 'Local adjudication only. Excluded from benchmark labels and evaluation.',
    links: rows.flatMap(({ c, history }) => {
      const v = history.at(-1);
      return v?.action === 'link' ? [{ a_id: c.a_id, b_id: v.b_id, ruling_id: v.id }] : [];
    }),
  };
}
