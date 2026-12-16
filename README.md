# Assigned

## Integrating changes

Start feature branches from `develop` and push them as `feat/<name>` or
`feature/<name>`. GitHub Actions opens one PR into `develop` per feature branch.
Feature work goes through that PR. Keep direct pushes off `develop` and `main`.

Vale merges after **Build and smoke test** passes for the current PR changes.
The check installs both packages from their lockfiles, lints and builds the
frontend, and verifies that the backend answers an HTTP request. GitHub may
require approval to start the PR check when Actions opens the PR. Use
**Approve workflows to run** on the PR when prompted.

The automatic PR workflow needs **Allow GitHub Actions to create and approve pull
requests** enabled under repository Settings → Actions → General. The workflow
only opens PRs.

GitHub branch protection requires a supported plan for this private repository.
Until it is available, the PR and CI rules depend on the team following them.

To roll back this setup, revert the setup PR through a new PR into `develop`.
Disable **Allow GitHub Actions to create and approve pull requests** if no other
workflow relies on it.
