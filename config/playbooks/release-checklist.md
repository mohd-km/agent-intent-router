---
title: Release checklist
functions: [build, operations]
priority: 10
---
# Release checklist

Ship small, reviewed changes and prove each one live before calling it done.

- Run the full test suite before any release.
- Release only a reviewed commit from the main branch.
- Check the live URL returns 200 after every deploy.
- Roll back first, debug second, when health checks fail.
