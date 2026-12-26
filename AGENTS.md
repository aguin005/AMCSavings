# How I want you to work

These are standing requests. They count for every task here, as if I typed them each time.

1. **Start fresh.** I merge on GitHub without telling you. Before each new change, run `git fetch origin` and look at your pull request. If it was merged, restart your branch from `origin/main` and open a new pull request for the new work.
2. **Check with `tools/check`.** Run every test and browser script through it: `tools/check` for all of them, `tools/check FILE` for one. It runs them side by side, saves the full output and fails when they fail, so run it once and don't pipe it.
3. **Keep your browser checks.** Add them to `tests/NAME.suite.mjs`, like the ones already there, and commit them with the change. For a small change of looks, a screenshot is enough: in `tools/check look.cjs`, `require('playwright')` works and `process.env.URL` is the app, which `tools/check` starts and stops, so you never start a server yourself.
4. **This project is public.** Personal details I mention stay out of code, examples, tests, commits and pull requests.
5. **Phones keep old files for a while.** When you change `app.js` or `style.css`, raise the build number in every place the README names under "For developers", so a new page never runs with an old script.
6. **Finish the job.** Commit, push and open the pull request without asking: this is me asking. Leave the merging to me.
