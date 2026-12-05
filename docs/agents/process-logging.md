# Process logging

The process log in `docs/proces/` is a teaching showcase, written in Flemish
Dutch (no Hollandisms; English tech terms keep Dutch articles). Prompts,
questions, answers and agent briefs are quoted verbatim in their original
language. No em-dashes.

Only the manager (the top-level Claude session) writes the log. Subagents report
back in their final message; the manager quotes or summarizes.

## Per milestone: `docs/proces/mijlpalen/Mx-<slug>.md`

1. **Opdracht:** the brief to each agent, verbatim in a fenced block.
2. **Resultaat:** what the agent delivered (commits, tests), summarized.
3. **Review:** QC findings and the manager's own review; what was accepted,
   rejected or sent back, and why.
4. **Beslissingen:** new entries also go into `beslissingen.md`.
5. **Reflectie:** what went well, what the AI got wrong, where human oversight
   mattered or would have mattered.

Also add a dated line to `logboek.md`. Run `prettier --write` on changed files
and commit as `Log milestone Mx in process log`.
