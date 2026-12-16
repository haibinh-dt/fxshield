# Build log

Bug reports use this format: symptom, how found, root cause, fix, regression test id.

## Bugs

_None reported yet._

## Known limitations

- **Stress is measured from the budget rate (open decision #2, Phase 1).** The policy calculator applies the stress
  percentage to the budget rate (25,600 × (1 − 3.7%) = 24,652.8), not to the current spot or forward rate. This is
  deliberate: the budget rate is the company's planning baseline and the loss limit is set against budget. Effect: if
  spot has already moved away from budget, the stressed rate does not start from today's market. Recorded in CLAUDE.md
  ("Policy calculator details"); covered by tests P03 and P08.
- **Audit chain cannot detect deletion of the newest entry.** `auditVerify` recomputes every hash and checks each
  `prevHash` link, so editing any entry or deleting any entry except the last is detected (tests A03, A04). Removing
  the newest entry leaves a shorter chain that is still internally valid. Detecting this needs an external anchor
  (e.g. storing the latest hash and entry count somewhere the editor cannot change), which the file:// prototype does
  not have.
