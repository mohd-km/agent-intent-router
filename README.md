# Agent Intent Router

Give the router a task in plain English. It can classify the department, suggest tools and a playbook, or return a work packet with both results. The tool and playbook lookup runs locally and makes no model calls.

I adapted this open-source edition from the private Digital Brain system I use daily. This package runs on one computer with its own catalog and cache. It ships without the private accounts, integrations and personal records from my setup.

[Try the browser demo](https://router.mohammed-km.in)

## Quick start

Use Node.js 22 or newer. The package has no npm dependencies.

```sh
git clone https://github.com/mohd-km/agent-intent-router.git
cd agent-intent-router
npm install
npm test
npm run demo
npm run setup
```

The demo uses a temporary cache and works offline. Setup writes a local `.env` and defaults to the offline mock. Choose `rules` to skip fallback entirely.

![Terminal capture showing directive, rules, mock and cached classifications](docs/screenshot-desktop.png)

## How it works

```mermaid
flowchart TD
    A["Task text and optional app, channel and title"] --> B["Layer 1 · Directive and signal scoring"]
    B -->|Clear match| E["Layer 3 · Department context pack"]
    B -->|Ambiguous| C["Layer 2 · Local JSON cache"]
    C -->|Cache hit| E
    C -->|Cache miss| D["Asynchronous batch · optional model or offline mock"]
    D -->|Valid department| E
    D -->|Unresolved| G["General context"]
    A --> F["Deterministic capability, tool and playbook lookup"]
    E -->|Suggested playbook| F
    E --> H["Structured work packet"]
    G --> H
    F --> H
```

1. **Rules.** A directive such as `/eng` or `research:` wins. Otherwise strong signals, distinct weak signals and app or channel priors are scored. A close result goes to fallback.
2. **Fallback.** A batch checks the local cache, deduplicates unresolved tasks and sends up to 12 at a time to the selected provider. Cached files store the department under a hashed request fingerprint. A provider can return an unresolved result.
3. **Context.** A department adds its scope, review lens, suggested playbooks and skills. The nine directives are `/eng`, `/research`, `/design`, `/ops`, `/finance`, `/legal`, `/sales`, `/marketing` and `/personal`.

4. **Scars.** Each work packet attaches up to four matching scars from the local scar ledger (`config/scars.jsonl` plus optional `data/scars.jsonl`) on Turn 1, ranked by department and task keywords with zero model calls. Recurring corrections in `data/corrections.jsonl` can graduate automatically into the scar ledger via `--promote-scars`.

The catalog matches full words, phrases and explicit tool names. It returns a ranked capability list, suggested native tools or MCP connector IDs, and a playbook. A work packet also includes the objective, context, matching scars, recipe and a completion check. Tool IDs are suggestions for the host application to resolve against its installed connectors.

## CLI and JavaScript

```sh
npm start -- --classify "/design Review the wireframe"
npm start -- --tool "Find primary sources for a literature review"
npm start -- --pack "Review the GitHub pull request and run unit tests"
printf '%s\n' '["/eng Check the build", "Tidy up the numbers and receipts"]' | npm start -- --batch
npm start -- --promote-scars
npm start -- --promote-scars --apply
npm start -- --audit-coverage
npm start -- --add-tool issue-board version-control --kind native --keyword "ticket tracker"
```

Each mode prints JSON. `--promote-scars` previews recurring corrections from `data/corrections.jsonl` that qualify for graduation (merged entries or repeated keyword pairs), and `--apply` appends up to two deduplicated rules per run to `data/scars.jsonl`. `--audit-coverage` checks domain-to-tool references, unassigned tools and default playbooks. `--add-tool` writes to `data/tools/`. Edit `config/catalog.json` in a checkout to add a capability or playbook. Use `npm run benchmark` to measure both rules and routing on your machine, excluding process startup and catalog loading.

```js
import { createRouter } from 'agent-intent-router'

const router = createRouter({ provider: 'rules' })
const route = router.routeIntent('Review the GitHub pull request')
const packet = await router.buildWorkPacket({
  text: 'Review the account before the call',
  app: 'crm'
})
```

The router loads its catalog when created. Create a new instance after changing the local catalog. `classifyBatch(items)` accepts strings and objects with `text`, `title`, `app` and `channel`.

## Fallback options

| Provider | Setup |
| --- | --- |
| `mock` | Default. Runs on your computer with a small deterministic rule set for demos. |
| `rules` | Uses the first layer only. Ambiguous tasks stay unresolved. |
| `claude`, `codex`, `gemini` | Install a current CLI, authenticate it and put the executable on your PATH. Use WSL if your Windows installation exposes only a command shim. |
| `ollama` | Start Ollama and set `ROUTER_MODEL` to an installed model. The default endpoint is local. |
| `api` | Set `ROUTER_BASE_URL` to an OpenAI-compatible base URL, usually ending in `/v1`, and set `ROUTER_MODEL`. Supply `ROUTER_API_KEY` if needed. |

A selected hosted provider receives only unresolved tasks and their classification metadata. For an entirely offline workflow use `mock`, `rules` or a local Ollama endpoint. Local cache and config files are ignored by Git.

## Related projects

| Project | Role |
| --- | --- |
| [Digital Brain](https://brain.mohammed-km.in) | Walkthrough of the private system this router came from. |
| [Agent Engine](https://github.com/mohd-km/agent-engine) | Routes jobs across agents and machines. |
| [MCP Connector Hub](https://github.com/mohd-km/mcp-connector-hub) | Finds and loads connectors on demand. |
| [Memory Hub](https://github.com/mohd-km/memory-hub) | Tracks tasks, job state and approvals. |

[MIT license](LICENSE).
