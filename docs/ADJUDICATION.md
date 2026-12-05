# Adjudicating a proposed catalogue link

[Open Adjudicate](https://cbratkovics.github.io/entity-resolution/lab/#/adjudicate)

A MusicBrainz release group can have competing Discogs master candidates. The decision here
is whether the available evidence supports a particular link. Rejecting a candidate says
nothing about masters outside this exhibit.

## Try a disagreement

Choose **Try a simulated disagreement**. The Lab assigns example choices to frozen cases
with multiple candidates. These examples demonstrate the controls. They do not measure
reviewer behavior. The simulation flag travels with both downloads.

Inspect the case evidence, including method choices, ambiguity and available labels.
Use a distinct adjudicator alias, choose an outcome and explain the evidence behind it.
Save a bundle. Reopen the case with a reason and check that its link leaves the export.
Resume the original bundle to inspect the earlier state.

## Compare independent reviews

1. Agree on a snapshot, scenario and set of case IDs. Reviewers use separate browser
   profiles and record their choices in **Cases**. Each downloads **Receipt → export
   ledger JSON**. Importing into Receipt would merge their histories.
2. In **Adjudicate**, select the same scenario and supply distinct aliases and ledger
   files. The comparison uses only that scenario. Sandbox events are excluded. A resume
   also needs the same scenario, including any floor or replay controls.
3. Work through disagreements first. A single review waits for a second opinion.
   Collect updated exports and start a new queue when evidence changes. Keep the old
   bundle for audit. Rulings never transfer automatically to changed inputs.
4. Record a link, find no supported link among the listed candidates, or defer for
   evidence. Every decision requires a rationale. Reopen with a reason before revising.
5. **Save review bundle** before closing or refreshing. It contains both scoped histories,
   aliases, notes and rulings. **Export approved links** contains only current explicit
   links, keyed by MusicBrainz ID with the Discogs ID and ruling ID. Retain the bundle
   alongside the mapping for the underlying evidence.

## Interpretation and limits

The queue uses the union of cases with live decisions. Each history is replayed separately
after undo. A pending deferral takes precedence over an earlier acceptance. Otherwise the
accepted candidate or the set of rejected candidates defines the reviewer's position.
Matching positions count as agreement, joint deferrals are listed separately, and differing
positions count as disagreements. The paired count includes joint deferrals. Agreement
never approves a link automatically.

The reader checks the snapshot and analytical digest, scenario, case and candidate IDs,
event order, shared event IDs, reversal targets and ruling chain. Rulings point to each
reviewer's latest live event and the preceding ruling, if any. A resumed session recomputes
the queue from the underlying events.

This is a local retrospective exercise. Aliases are self-reported and files are editable.
The browser cannot authenticate reviewers, guarantee independence or provide tamper-proof
audit storage. Use non-sensitive aliases and notes. The curated cases can reveal labels
and do not form a blind or representative study. The workflow never updates source
catalogues, training labels, warehouse tables or published evaluation metrics.
