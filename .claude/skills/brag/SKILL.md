---
name: brag
description: Summarize what has been built in this repo as a short, punchy list of highlights. Use when the user types /brag or asks to brag about the project.
---

Give a short brag summary of the repo's recent work:

1. Run `git log --oneline | head -30`, `git log --format='%ad' --date=short | sort | sed -n '1p;$p'`, and count commits, tracked files and `scripts/test-*.js`.
2. Group the commits into 4-6 themes (performance, features, migration, tooling, etc.).
3. Reply with the stats line plus one bullet per theme, concrete and specific. No fluff, under 15 lines.
