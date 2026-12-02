# Dulabx Labs

New Dulabx projects, built in the open by the Dulabx agent team. Each project lives in its own folder and is published at `https://dulabx-company.github.io/labs/<project>/`.

## Adding a project
1. Create `<project-slug>/` with an `index.html` (plain HTML/CSS/JS, no build step, no secrets, no paid APIs) and a `README.md` saying what it does and for whom.
2. Add a line to `projects.json`: `{"slug", "name", "summary", "status": "alpha" | "beta" | "live"}`.
3. Push a branch: the checks run, and it merges and deploys itself when they pass.
