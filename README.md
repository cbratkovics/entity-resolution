# Entity resolution: Discogs masters against MusicBrainz release groups

Record linkage between two open music catalogues, measured against labelled ground truth.

[Live site](https://cbratkovics.github.io/entity-resolution/) · [Decision Lab](https://cbratkovics.github.io/entity-resolution/lab/) · [dbt docs](https://cbratkovics.github.io/entity-resolution/dbt/) · [Findings](docs/FINDINGS.md) · [Methods card](docs/METHODS_CARD.md) · [Brief](docs/BRIEF.md) · ![ci](https://github.com/cbratkovics/entity-resolution/actions/workflows/ci.yml/badge.svg)

**[Adjudicate competing reviews](https://cbratkovics.github.io/entity-resolution/lab/#/adjudicate)** ·
Try a simulated disagreement or compare independent reviewer exports. Inspect the evidence,
record a ruling and reopen it to see how the approved links change.
[Workflow and limits](docs/ADJUDICATION.md)

## What the numbers say

- **What was linked.** The run sampled 482,514 MusicBrainz Album release groups and compared
  them with 481,860 sampled Discogs masters. <!-- cite: artifacts/manifest.json#counts.musicbrainz.sampled; artifacts/blocking_report.json#b_records -->
  Blocking was evaluated on 241,752 in-scope truth pairs. <!-- cite: artifacts/blocking_report.json#pair_completeness.truth_pairs -->
  Unlinked MusicBrainz records are unlabelled—not known non-matches—so they inform coverage,
  not the accuracy metrics.
- **Blocking made the comparison tractable.** Five keys recover about 96.3% of those truth
  pairs before the per-record candidate cap and about 96.2% after it, reducing the candidate
  set to 7,595,477 pairs rather than scoring the full cross-product. <!-- cite: artifacts/blocking_report.json#pair_completeness.union; artifacts/blocking_report.json#pair_completeness.after_cap; artifacts/blocking_report.json#candidate_pairs_after_cap -->
- **Fixed weighted rules have the highest F1 at the selected tiers.** On the test fold, recall here uses only
  labelled records whose true match survived blocking. At auto-accept, `rules_v1` has precision 0.994615 and recall 0.930917, for F1 0.961712;
  `learned_v1` trades recall for higher precision, reaching 0.999344 precision at 0.849952
  recall and F1 0.918614.
  <!-- cite: artifacts/eval_rules_v1.json#metrics.at_auto_accept.precision; artifacts/eval_rules_v1.json#metrics.at_auto_accept.recall_labelled; artifacts/eval_rules_v1.json#metrics.at_auto_accept.f1; artifacts/eval_learned_v1.json#metrics.at_auto_accept.precision; artifacts/eval_learned_v1.json#metrics.at_auto_accept.recall_labelled; artifacts/eval_learned_v1.json#metrics.at_auto_accept.f1 -->
- **The learned method can suit precision-first workflows.** At its specified tier settings it
  sends 6,016 test-fold records to review, versus 25,076 for rules. <!-- cite: artifacts/eval_learned_v1.json#metrics.ambiguity_rule.review_queue; artifacts/eval_rules_v1.json#metrics.ambiguity_rule.review_queue -->
  That smaller queue is not a free improvement: the learned method also has lower labelled
  recall and coverage at its different thresholds.
- **Unverified accepts are the coverage-versus-accuracy exhibit.** `rules_v1` auto-accepts 4,501
  unlabelled test-fold records, 0.093498 of its accepts, against 1,103 and 0.027062 for
  `learned_v1`; they lift coverage and are excluded from every accuracy figure.
  <!-- cite: artifacts/eval_rules_v1.json#metrics.unverified_accepts.count; artifacts/eval_rules_v1.json#metrics.unverified_accepts.share_of_accepts; artifacts/eval_learned_v1.json#metrics.unverified_accepts.count; artifacts/eval_learned_v1.json#metrics.unverified_accepts.share_of_accepts -->
- **Calibration changes when we select a match.** On the test fold, the learned model’s
  expected calibration error (ECE) was 0.000147 across candidate pairs and 0.047858 for top
  candidates. <!-- cite: artifacts/eval_learned_v1.json#metrics.calibration.pair_level.ece; artifacts/eval_learned_v1.json#metrics.calibration.decision_level.ece -->
  Its top choices were underconfident in every populated bin. The observed
  match rate exceeded the mean predicted probability in each bin. The uncalibrated rules
  score had a pair-level ECE of 0.402040.
  <!-- cite: artifacts/eval_rules_v1.json#metrics.calibration.pair_level.ece; artifacts/eval_learned_v1.json#metrics.calibration.decision_level.bins -->

`docs/FINDINGS.md` carries the full argument with the review-budget table and the limitations.

## Overview

Discogs masters (side B) are matched to MusicBrainz release groups (side A, chosen after
profiling both candidates, ADR-0001). Because side A publishes its own links to Discogs, every
method is compared on the same held-out labelled test-fold records: precision, recall against
labelled pairs, pair completeness of the blocking step, calibration of the probabilities, and
the size of the human review queue at the chosen thresholds. Coverage (how many records got a
match) is reported beside precision (how many of those matches are right), because in this data
they are not the same number.

**Status.** Complete for v1 (`docs/BRIEF.md` Phase 6): three methods evaluated on a held-out
test fold of labelled pairs, a dbt warehouse that reconciles to the artifacts, a docs site
rendered from the exported marts, and a findings document with numbered limitations.

## How this was built

The implementation follows `docs/BRIEF.md`, with phase gates and an ADR for every departure
([0001](docs/adr/0001-side-a-musicbrainz-and-album-sample-scope.md),
[0002](docs/adr/0002-musicbrainz-first-release-year-from-core-tables.md),
[0003](docs/adr/0003-fold-by-a-record.md),
[0004](docs/adr/0004-various-artists-canonical-token.md),
[0005](docs/adr/0005-mapping-table-scope.md)), and CI that fails on any number in the docs
without an artifact citation whose value matches.

## Pipeline

```mermaid
flowchart LR
    dumps["Discogs and MusicBrainz dumps"] --> adapters["Source adapters"]
    adapters --> sample["Deterministic sample and truth audit"]
    sample --> blocking["Blocking"]
    blocking --> features["Pair features"]
    features --> methods["exact / rules / learned methods"]
    methods --> artifacts["Committed artifacts"]
    artifacts --> bronze["dbt bronze"] --> silver["dbt silver"] --> gold["dbt gold"]
    gold --> site["Docs site"]
```

## Why ground truth matters

A matcher that reports "linked most records" has said nothing about how many of those links
are right. This project separates the two claims: `coverage` is a volume measure, `precision`
is an accuracy measure, and `recall_labelled` counts correct accepts over labelled
records whose true match survived blocking. Overall recall also counts blocking misses. Every number
is read from a committed artifact and cited by key; `scripts/check_numbers.py` fails CI when a
number in this file has no citation or does not match its artifact.

## Methods compared

| method_version | definition | fitted on |
|---|---|---|
| `exact_v1` | normalised title and full artist credit equal, year equal or missing | nothing |
| `rules_v1` | fixed-weight score over title, artist and year agreement; thresholds chosen on the `fit` fold | thresholds: `fit` |
| `learned_v1` | gradient-boosted classifier on the pair features; isotonic calibration on the `calibrate` fold | model: `fit`; calibrator: `calibrate` |

All three share the same blocking, pair features, folds and tiering step, so the comparison is
controlled even though each method has its documented thresholds. Every reported metric comes
from the `test` fold.

## Results

<!-- generated:results start -->
| method | pair completeness (test) | precision | recall (labelled) | recall (overall) | F1 | coverage | unverified accepts | review queue | ECE (decisions) |
|---|---|---|---|---|---|---|---|---|---|
| `exact_v1` | 0.963884 | 0.998733 | 0.760858 | 0.733379 | 0.863717 | 0.378315 | 1,009 (0.027622 of accepts) | 207 | 0.093735 |
| `rules_v1` | 0.963884 | 0.994615 | 0.930917 | 0.897296 | 0.961712 | 0.498566 | 4,501 (0.093498 of accepts) | 25,076 | 0.012978 |
| `learned_v1` | 0.963884 | 0.999344 | 0.849952 | 0.819255 | 0.918614 | 0.422113 | 1,103 (0.027062 of accepts) | 6,016 | 0.047858 |

Keys, per method, in `artifacts/eval_<method_version>.json#metrics`: `pair_completeness_test`, `at_auto_accept.precision`, `at_auto_accept.recall_labelled`, `recall_overall`, `at_auto_accept.f1`, `coverage`, `unverified_accepts.count`, `unverified_accepts.share_of_accepts`, `ambiguity_rule.review_queue`, `calibration.decision_level.ece`. Every metric is on the test fold; precision, recall and F1 are over labelled A records; coverage counts every test-fold A record.
<!-- generated:results end -->

## Coverage is not precision

Half of the sampled A records carry no MusicBrainz link to Discogs, so nothing they are matched
to can be verified. <!-- cite: artifacts/manifest.json#sample.thresholds.a.unlinked_share_actual -->
Coverage counts them; precision does not. `rules_v1` auto-accepts 4,501
unlabelled test-fold records, 0.093498 of its accepts, and `learned_v1` 1,103, 0.027062 of its
accepts; those accepts lift coverage and are excluded from every accuracy figure by
construction. <!-- cite: artifacts/eval_rules_v1.json#metrics.unverified_accepts.count; artifacts/eval_rules_v1.json#metrics.unverified_accepts.share_of_accepts; artifacts/eval_learned_v1.json#metrics.unverified_accepts.count; artifacts/eval_learned_v1.json#metrics.unverified_accepts.share_of_accepts -->
`docs/METHODS_CARD.md` carries the method records and metric definitions; the site renders the
same figures as charts.

Site: https://cbratkovics.github.io/entity-resolution/ (published by `pages.yml` once Pages is enabled).

## Decision Lab

The results page reports how good each method is; the Decision Lab at
[`/entity-resolution/lab/`](https://cbratkovics.github.io/entity-resolution/lab/) asks the
question a policy owner decides: which records to accept automatically, which to send to
review, which to leave unresolved, and what evidence and trade-offs justify that. It is a
static, local-first workbench (`apps/decision-lab/`, ADR-0006) over the frozen benchmark:

- **Compare** the three methods at their recorded thresholds, with every metric's numerator,
  denominator and artifact key beside it, and price a review budget against the exported
  review-floor points only (no interpolation; "no supported setting meets this budget" is a
  valid answer).
- **Inspect** curated real cases from the test-fold mapping exhibits: chosen candidates, tiers,
  exported gaps, block keys, method agreement versus within-method ambiguity, and the exact
  state of every missing field (not exported, truth unavailable, single candidate). Identifiers
  and numbers only; source-site links are built from validated ids.
- **Decide** locally: accept, reject a candidate, defer, undo, with reason codes and a
  rationale; export a decision receipt or the review-event ledger as JSON and import it back
  under the same snapshot. These are user decisions kept in the browser, never labels, mapping
  writes or measured outcomes; the benchmark metrics do not move.
- **Replay** any policy over the whole test fold for `exact_v1` and `rules_v1`, whose decision
  values are pure functions of the frozen features, and see the replay reconcile to the
  evaluation artifact at the recorded policy. `learned_v1` has no frozen model, so its replay is
  declared unavailable rather than reconstructed (ADR-0007).
- **Sandbox** the mechanics on an unmistakably synthetic fixture (ties, boundaries, single and
  no-candidate records, a duplicate-join distortion) that never enters a real figure.

The lab reads compact exports under `artifacts/lab/` built by `make lab-export` and checked by
`make lab-check`; `docs/DECISION_LAB.md` has the architecture and contracts,
`docs/LAB_QA_GUIDE.md` the case-by-case review guide. Node is needed only for `make lab-dev`,
`lab-test`, `lab-build` and `lab-verify`.

## How to run

```
make setup    # uv sync --frozen (Python 3.12, runtime + dev)
make lint     # ruff check, ruff format --check, sqlfluff
make test     # pytest; real-data tests skip when data/ is absent
make dbt      # dbt build against the committed artifacts, docs generate, description check
make docs     # regenerate docs/METHODS_CARD.md and run the number and placeholder checks
make smoke    # all of the above from a fresh clone in a temp dir
make full     # the full build over the real dumps (network; about an hour cold on the owner's machine, see docs/REPRODUCIBILITY.md)
make lab-export lab-check   # build and verify the Decision Lab export under artifacts/lab/
make lab-test lab-build     # Node: type check, unit tests, production build of apps/decision-lab
make lab-verify             # lab-check, lab-test, lab-build and the Playwright browser journeys
```

`data/` holds the dumps and every derived row and is git-ignored. Committed data is limited
to aggregates, hashes, native identifiers, scores, tiers and JSON artifacts. The full build is
owner-run: it needs about `14 GiB` of disk for the dumps and extracted tables and about `10 GiB`
of memory in the feature stage (`docs/REPRODUCIBILITY.md`); the `verify` workflow checks the
committed artifacts without it.

## What is and is not proven

- Proven by tests on the committed tree: every artifact validates against its schema, the
  warehouse reconciles to the artifacts to 1e-9, the mapping exhibits match the hashes in the
  method records, no record attribute is tracked by git, and every number in the docs cites an
  artifact key whose value matches.
- Proven on the real sample, on the owner's machine: fitted objects saw only their folds (no
  test-fold A record in any fitted index; thresholds recompute from the fit fold alone), two
  full runs are byte-identical, and 200 stored pairs recompute exactly from the raw fields.
- Not proven: anything about records outside the Album scope or without a label (unlinked is
  not non-match), the stability of the learned model under refitting, and the equality of the
  derived first-release year with MusicBrainz's own. `docs/FINDINGS.md` lists every limitation.

## Data and licences

Discogs monthly data dump (masters), CC0, from data.discogs.com; MusicBrainz core database
dump, CC0, from data.metabrainz.org; Wikidata (profiled, not used as a side), CC0. Verbatim
licence text, URLs, dump dates and what is loaded from each are in `docs/DATA_SOURCES.md`.
The code is MIT licensed (`LICENSE`); the data is CC0 as recorded in `docs/DATA_SOURCES.md`, stays
under `data/` and never enters git.
