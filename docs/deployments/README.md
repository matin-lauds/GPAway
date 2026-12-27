# GPAway-WKU deployment history

This directory preserves deployment metadata available at the time of the repository migration. All timestamps use UTC. The new repository’s Deployments page lists deployments initiated there. The original commit IDs refer to the earlier repository.

| Platform record | Count | What the archive contains |
| --- | ---: | --- |
| [GitHub Pages deployments](pages.json) | 76 | Original deployment IDs, branches, commits, timestamps, and status events |
| [GitHub Pages builds](builds.json) | 76 | Build results, commits, timestamps, and durations |
| [Vercel deployments](vercel.json) | 80 | Deployments from the `gpaway` project that match commits in the previous repository’s local history, including target environments and status |

The platforms record deployments and builds independently, so their counts can differ. Direct file uploads to Vercel have no associated Git commit and remain in the original project.

This archive is for historical reference. It contains no original logs, build artifacts, or environment variables. It performs no deployments or rollbacks.

[Return to GPAway](../../README.md)
