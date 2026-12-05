import { useEffect, useState } from 'react';
import { ErrorState, Loading } from '../components/common';
import { ScenarioPicker } from '../components/ScenarioPicker';
import {
  candidates,
  evaluate,
  example,
  mappings,
  pair,
  rule,
  type Choice,
  type Context,
  type Queue,
  type Row,
} from '../lib/adjudication';
import { downloadJson, readFileText } from '../lib/download';
import { buildHash } from '../lib/router';
import { useCore, useStore } from '../store';

export interface Session {
  ctx: Context;
  queue: Queue;
}
type Props = { session: Session | null; update: (session: Session | null) => void };

async function read(file?: File) {
  if (!file || !file.size || file.size > 32 * 1024 * 1024) throw Error('Choose a nonempty JSON file up to 32 MB.');
  return JSON.parse(await readFileText(file));
}

function Review({ name, opinion }: { name: string; opinion: Row['a'] }) {
  return (
    <div className="panel wrap">
      <strong>{name}</strong>
      <p>{opinion?.position ?? 'Awaiting review'}</p>
      {opinion?.live.map((e) => (
        <div className="small" key={e.event_id}>
          {e.action.replaceAll('_', ' ')} {e.b_id} · {e.reason_code.replaceAll('_', ' ')}
          <p>{e.rationale || 'No note supplied'}</p>
        </div>
      ))}
    </div>
  );
}

function RulingForm({ row, save }: { row: Row; save: (choice: Choice) => void }) {
  const last = row.history.at(-1);
  const locked = last && last.action !== 'reopen';
  const [choice, setChoice] = useState('');
  const [alias, setAlias] = useState('');
  const [reason, setReason] = useState('');
  if (!row.a || !row.b)
    return (
      <p className="notice">A second review is required. Collect a new pair of exports to review this case.</p>
    );
  return (
    <form
      className="panel"
      onSubmit={(e) => {
        e.preventDefault();
        const b = choice.startsWith('link:') ? choice.slice(5) : null;
        save({
          adjudicator: alias.trim(),
          rationale: reason.trim(),
          b_id: b,
          action: locked ? 'reopen' : b ? 'link' : choice === 'defer' ? 'defer' : 'no_supported_link',
        });
      }}
    >
      <div className="controls">
        <label>
          Adjudicator alias
          <br />
          <input type="text" required maxLength={32} value={alias} onChange={(e) => setAlias(e.target.value)} />
        </label>
        {!locked && (
          <label>
            Ruling
            <br />
            <select aria-label="Ruling" required value={choice} onChange={(e) => setChoice(e.target.value)}>
              <option value="">Choose an outcome</option>
              {candidates(row.c).map((id) => (
                <option key={id} value={'link:' + id}>
                  Link to Discogs {id}
                </option>
              ))}
              <option value="no_supported_link">No supported link among these candidates</option>
              <option value="defer">Defer for more evidence</option>
            </select>
          </label>
        )}
      </div>
      <label>
        {locked ? 'Reason for reopening' : 'Rationale'}
        <textarea required maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <button className="primary" disabled={!reason.trim() || !alias.trim() || (!locked && !choice)}>
        {locked ? 'Reopen case' : 'Record ruling'}
      </button>
    </form>
  );
}

function status(row: Row) {
  const last = row.history.at(-1);
  return !last || last.action === 'reopen' ? 'open' : last.action.replaceAll('_', ' ');
}

function Workbench({ session, update }: { session: Session; update: Props['update'] }) {
  const { queue, ctx } = session;
  const { rows, bundle } = queue;
  const [id, select] = useState('');
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const row = rows.find((r) => r.c.a_id === id) ?? rows[0]!;
  const paired = rows.filter((r) => r.a && r.b);
  const links = mappings(queue);
  const conflicts = paired.filter((r) => r.status === 'disagreement').length;
  return (
    <>
      {bundle.source === 'simulation' && (
        <p className="notice">
          Simulation · These reviews are invented examples over frozen catalogue evidence. Exports carry the
          simulation flag.
        </p>
      )}
      <p className="wrap">
        <strong>{bundle.scenario_id}</strong> · {paired.length} paired · {conflicts}{' '}
        {conflicts === 1 ? 'disagreement' : 'disagreements'} · {rows.length - paired.length} awaiting review ·{' '}
        {links.links.length} {links.links.length === 1 ? 'approved link' : 'approved links'}
      </p>
      <div className="button-row">
        <button onClick={() => downloadJson('adjudication-' + bundle.source + '.json', bundle)}>
          Save review bundle
        </button>
        <button
          disabled={!links.links.length}
          onClick={() => downloadJson('links-' + bundle.source + '.json', links)}
        >
          Export approved links
        </button>
        <button onClick={() => setConfirm(true)}>Close queue</button>
      </div>
      {confirm && (
        <div className="notice">
          Unsaved rulings will be lost. <button onClick={() => update(null)}>Discard session</button>{' '}
          <button onClick={() => setConfirm(false)}>Cancel</button>
        </div>
      )}
      <p className="small">
        Save before refreshing or leaving the site. Bundles contain aliases, notes and both review histories for
        this scenario. Only explicit active links enter the mapping export.
      </p>
      <label>
        Review queue
        <select
          className="queue-picker"
          value={row.c.a_id}
          onChange={(e) => {
            select(e.target.value);
            setError('');
          }}
        >
          {rows.map((r) => (
            <option key={r.c.a_id} value={r.c.a_id}>
              {r.status} · {status(r)} · {r.c.a_id}
            </option>
          ))}
        </select>
      </label>
      <h3 className="wrap">MusicBrainz {row.c.a_id}</h3>
      <p>
        {row.c.comparison.note}{' '}
        <a href={buildHash('cases', { caseId: row.c.a_id })} target="_blank" rel="noopener noreferrer">
          Inspect full evidence in a new tab
        </a>
      </p>
      <div className="record-pair">
        <Review name={bundle.left.reviewer} opinion={row.a} />
        <Review name={bundle.right.reviewer} opinion={row.b} />
      </div>
      <p role="status">
        Current ruling · <strong>{status(row)}</strong> {row.history.at(-1)?.b_id}
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <RulingForm
        key={row.c.a_id + ':' + row.history.length}
        row={row}
        save={(choice) => {
          try {
            update({ ctx, queue: rule(queue, row, choice, ctx) });
            setError('');
          } catch (err) {
            setError(String(err));
          }
        }}
      />
      {row.history.length > 0 && (
        <>
          <h3>Ruling history</h3>
          <ol className="wrap">
            {row.history.map((h) => (
              <li key={h.id}>
                <strong>
                  {h.action.replaceAll('_', ' ')} {h.b_id}
                </strong>{' '}
                · {h.adjudicator} · {h.at_utc}
                <p>{h.rationale}</p>
              </li>
            ))}
          </ol>
        </>
      )}
    </>
  );
}

export function Adjudicate({ session, update }: Props) {
  const core = useCore();
  const { ensureCases, cases, scenario } = useStore();
  useEffect(() => {
    ensureCases();
  }, [ensureCases]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (cases.status === 'error') return <ErrorState error={cases.error} />;
  if (!core || cases.status !== 'ready') return <Loading what="review evidence" />;
  const ctx = { ref: core.ref, scenario, cases: cases.data.cases };
  async function open(load: () => Promise<Queue>) {
    setBusy(true);
    try {
      update({ ctx, queue: await load() });
      setError('');
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="adjudication">
      <h2>Adjudicate reviews</h2>
      <p>
        Compare independent decisions on the same MusicBrainz record. Resolve disagreements first. Agreement alone
        never creates a link.
      </p>
      {session ? (
        <Workbench session={session} update={update} />
      ) : (
        <>
          <button className="primary" disabled={busy} onClick={() => open(async () => example(ctx))}>
            Try a simulated disagreement
          </button>
          <p>
            For your own reviews, use separate browser profiles. Each reviewer records decisions in{' '}
            <a href="#/cases">Cases</a> and exports a ledger from <a href="#/receipt">Receipt</a>. Choose their
            shared scenario below. Other scenarios are excluded.
          </p>
          <ScenarioPicker snapshot={core.snapshot} />
          <p className="small">
            Use distinct aliases for reviewers and adjudicators, up to 32 letters, digits, underscores or hyphens.
            Aliases are self-reported. Files stay in your browser and do not change the benchmark.
          </p>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <form
            className="panel"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              void open(async () =>
                pair(
                  ctx,
                  String(data.get('first')),
                  String(data.get('second')),
                  await read(data.get('a') as File),
                  await read(data.get('b') as File),
                ),
              );
            }}
          >
            {['first', 'second'].map((name, i) => (
              <div className="controls" key={name}>
                <label>
                  {name} reviewer alias
                  <br />
                  <input required name={name} type="text" maxLength={32} />
                </label>
                <label>
                  {name} ledger
                  <br />
                  <input required type="file" name={i ? 'b' : 'a'} accept=".json" />
                </label>
              </div>
            ))}
            <button disabled={busy}>Compare reviews</button>
          </form>
          <label>
            Resume a saved review bundle
            <br />
            <input
              type="file"
              accept=".json"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void open(async () => evaluate(await read(file), ctx));
              }}
            />
          </label>
        </>
      )}
    </section>
  );
}
