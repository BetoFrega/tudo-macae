# Triage labels

The skills use canonical workflow and category purposes. This file maps each purpose
to the label that exists in this repository's GitHub tracker.

| Kind | Canonical purpose | Tracker label | Meaning |
| --- | --- | --- | --- |
| workflow | needs triage | `needs-triage` | Maintainer investigation or evaluation is required |
| workflow | needs information | `needs-info` | Waiting for information from the reporter |
| workflow | ready for agent | `ready-for-agent` | Fully specified for autonomous execution |
| workflow | ready for human | `ready-for-human` | Human implementation or judgment is required |
| workflow | will not fix | `wontfix` | Intentionally not planned |
| category | product work | `enhancement` | Feature, experience improvement or usage measurement owned by product engineering |
| category | performance | `performance` | Slow or heavy pages, queries or deliveries, owned by maintenance (KTLO) |
| category | low information density | `low-info-density` | Content reported as reducible without losing relevant evidence |

Use the mapped tracker label whenever a skill names its canonical purpose. Workflow
labels describe the issue's current state; category labels are additive and remain
present while the issue moves through triage.

## Product work

Agents open issues from the same GitHub account, so `enhancement`, rather than the
author or assignee, reserves an issue for product engineering. In maintenance (KTLO)
work, skip every issue that carries it. Performance issues carry `performance`
instead. Bugs and other maintenance stay without `enhancement`.

Product engineering starts an issue that carries both `enhancement` and
`ready-for-agent`. Before applying `ready-for-agent`, the product manager states in
the body:

- the problem, who has it and the evidence;
- the expected outcome for that person;
- acceptance criteria that can be checked on screen or in the data;
- what is out of scope;
- the success measure and its expected value;
- open blockers, if any.

The product manager decides priority and scope, so a ready issue goes straight to
implementation. Ask Beto Frega first only when it involves new spending, legal texts
or personal data, an irreversible action, or a conflict with one of his decisions,
and the issue does not link his decision on that point.

Product engineering adds the model recommendation required by
[Executable Tickets](executable-tickets.md). It returns an incomplete issue with a
comment naming the gap and replaces `ready-for-agent` with `needs-info`. The product
manager completes the body and restores `ready-for-agent`.
