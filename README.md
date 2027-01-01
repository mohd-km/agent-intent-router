# Agent Intent Router

Give the router a task in plain English. It can pick a lead department, flag a second department for a handoff, and return a work packet with suggested tools, a playbook and quality checks. Short text tasks can skip model-based classification and tool suggestions.

I adapted this open-source edition from the private Digital Brain system I use daily. This package runs on one computer with its own catalog and cache. It ships without the private accounts, integrations and personal records from my setup.

[Try the browser demo](https://router.mohammed-km.in)

## Quickstart

Use Node.js 22 or newer. The package has no npm dependencies.

```sh
git clone https://github.com/mohd-km/agent-intent-router.git
cd agent-intent-router
npm install
npm test
npm run demo
npm run setup
```

The demo uses a temporary cache and works offline. Setup writes a local `.env` and defaults to the offline mock. Choose `rules` to skip fallback entirely. You can also copy the example file by hand:

```sh
cp .env.example .env
node src/cli.js --pack "Fix the failing unit tests in the login API"
node src/cli.js --compile-briefs config/playbooks
```

![Terminal capture showing directive, rules, mock and cached classifications](docs/screenshot-desktop.png)

## How it works

```mermaid
flowchart TD
    A["Task text and optional app, channel and title"] --> B["Layer 1 · Directive and signal scoring"]
    B -->|Clear match| E["Layer 3 · Department context pack"]
    B -->|Bounded text task| S["Fast · return the text for a direct response"]
    B -->|Other unresolved requests| C["Layer 2 · Local JSON cache"]
    C -->|Cache hit| E
    C -->|Cache miss| D["Asynchronous batch · optional model or offline mock"]
    D -->|Valid department| E
    D -->|Unresolved| G["General context"]
    B -->|Tool or playbook lookup| F["Deterministic capability, tool and playbook lookup"]
    E -->|Suggested playbook| F
    S --> H
    E --> H["Structured work packet"]
    G --> H
    F --> H
```

1. **Rules.** The router strips leading wrappers such as `Request:` or a `[Task handoff]` header ending at `Brief:`. It honors a directive such as `/eng` or `research:`. Otherwise it scores request signals, app and channel hints, and local feedback. A clear match can include a second department with strong evidence. For a close pair linked by words such as “for” or “about”, the earlier department leads and the later one supports it. A close pair joined by “and” stays unresolved when neither side has a clear lead.
2. **Fallback.** An unresolved request can use the local cache or the selected provider. The router deduplicates requests and sends up to 12 at a time. Cached files store the department under a hashed request fingerprint. A provider can return an unresolved result.
3. **Context.** Each department contributes a standing brief and a `quality_policy` alongside its scope, lens, playbooks and skills. The policy lists what to verify and which actions require approval. The host checks these gates before taking action. The public catalog uses six function directives. Existing shortcuts such as `/eng`, `/ops` and `/sales` still resolve through the legacy mapping.

### Fast requests and handoffs

A request such as `Summarize this: [pasted text]` gets `tier: "fast"` and `simple_llm_only: true`. The classifier skips its fallback provider and the work packet has no suggested tools. The host can answer directly without starting an agent. The router returns routing information, and the host produces the answer. Transforms are limited to 2,400 characters and 20 list items. Supplied attachments, external data, code changes and dependent actions can require the Think path.

`department` and `primary` carry the same lead department tag. `secondary_function` holds the optional second tag, and `secondaryContextPack` carries its standing brief, checks and approval requirements. For example, “Review the NDA for cash flow projections” leads with Legal and adds Finance. Both packs are available in `packet.classification`.

4. **Scars and executable vetoes.** Each work packet attaches up to four deduplicated matching scars from the local scar ledger (`config/scars.jsonl` plus optional `data/scars.jsonl`) on Turn 1, ranked by department and task keywords with zero model calls. Scars carrying a `veto_regex` compile into executable safety vetoes (`compileScarVetoes`, `checkScarVetoes`, `--check-veto`) so learned corrections block matching commands deterministically. Recurring corrections in `data/corrections.jsonl` can graduate automatically into the scar ledger via `--promote-scars`. Inline context packs (`formatContextPack`) stay bounded at 4,096 characters with active scars injected once and never duplicated across hops. Canonical `app` context takes precedence over conflicting legacy `functionTag` / `functionTags` hints.

The catalog matches full words, phrases and explicit tool names. It returns a ranked capability list, suggested native tools or MCP connector IDs, and a playbook. A work packet also includes the objective, context, matching scars, recipe and a completion check. Tool IDs are suggestions for the host application to resolve against its installed connectors.

## CLI and JavaScript

Run the CLI from a checkout with `node src/cli.js ...` (or `npm start -- ...`), or run `npm link` to expose the `agent-intent-router` command on your `PATH`.

```sh
npm start -- --classify "/design Review the wireframe"
npm start -- --tool "Find primary sources for a literature review"
npm start -- --pack "Review the NDA for cash flow projections"
npm start -- --pack "Summarize this: The library closes at noon on Friday."
npm start -- --record-feedback finance "Handle volunteer stipends and reimbursements"
npm start -- --score-feedback "Review stipends and reimbursements"
printf '%s\n' '["/eng Check the build", "Tidy up the numbers and receipts"]' | npm start -- --batch
npm start -- --promote-scars
npm start -- --promote-scars --apply
npm start -- --check-veto "git status"
npm start -- --audit-coverage
npm start -- --audit-drift ./scripts
npm start -- --compile-briefs config/playbooks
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

The router loads its catalog when created. Create a new instance after changing the local catalog. `classifyBatch(items)` accepts strings and objects with `text`, `title`, `app`, `channel`, `context` and `attachments`. The last two signal that a request depends on supplied material. The fallback receives only the cleaned request, title, app, channel and candidate tags.

## Teaching the router

Call `await router.recordFeedback(text, department)` on a corrected route. Use `await router.scoreFeedback(text)` to see the score boosts for a similar request. Consistent corrections add up to three points per department. An explicit department directive still takes precedence. The pure `classifyRules(item)` export runs without a feedback store.

Corrections stay in `data/feedback/` by default. Each file stores the corrected tag and up to 24 normalized terms from the cleaned request, indexed by a request hash. A repeat correction for the same normalized request replaces its earlier entry. Treat the stored terms as local data and use synthetic text in shared examples.

## Configuration

Every setting is optional. The router reads `.env` in the working directory, and real environment variables win over the file. Nothing in the package points at a personal path, account or address.

| Variable | Default | Purpose |
| --- | --- | --- |
| `ROUTER_PROVIDER` | `mock` | Fallback for unresolved requests: `mock`, `rules`, `claude`, `codex`, `gemini`, `ollama` or `api`. |
| `ROUTER_BASE_URL` | empty | Endpoint for `ollama` or `api`. |
| `ROUTER_MODEL` | empty | Model ID for `ollama` or `api`. This is the only place a model is named, and it is a runtime choice. |
| `ROUTER_API_KEY` | empty | Key for `api`, if your endpoint needs one. |
| `ROUTER_DATA_DIR` | `data` | Local cache, feedback, scars and your own `functions.json`. |
| `ROUTER_TIMEOUT_MS` | `20000` | Fallback request timeout. |

Your own files live in the data directory or are passed in code: `functions.json` for functions and projects, an action registry shaped like `config/tool-catalog.example.json`, a playbooks folder shaped like `config/playbooks/`, and an optional health ledger file.

### Fallback options

| Provider | Setup |
| --- | --- |
| `mock` | Default. Runs on your computer with a small deterministic rule set for demos. |
| `rules` | Uses the first layer only. Ambiguous tasks stay unresolved. |
| `claude`, `codex`, `gemini` | Install a current CLI, authenticate it and put the executable on your PATH. Use WSL if your Windows installation exposes only a command shim. |
| `ollama` | Start Ollama and set `ROUTER_MODEL` to an installed model. The default endpoint is local. |
| `api` | Set `ROUTER_BASE_URL` to an OpenAI-compatible base URL, usually ending in `/v1`, and set `ROUTER_MODEL`. Supply `ROUTER_API_KEY` if needed. |

A selected hosted provider receives only unresolved tasks eligible for fallback and their classification metadata. For an entirely offline workflow use `mock`, `rules` or a local Ollama endpoint. Local cache and config files are ignored by Git.

## Related projects

| Project | Role |
| --- | --- |
| [Digital Brain](https://brain.mohammed-km.in) | Walkthrough of the private system this router came from. |
| [Agent Engine](https://github.com/mohd-km/agent-engine) | Routes jobs across agents and machines. |
| [MCP Connector Hub](https://github.com/mohd-km/mcp-connector-hub) | Finds and loads connectors on demand. |
| [Memory Hub](https://github.com/mohd-km/memory-hub) | Tracks tasks, job state and approvals. |

## Functions and context packs

`config/functions.json` is the canonical example for **build**, **research**, **network**, **operations**, **health** and **personal**. Copy it to `<data-dir>/functions.json` to edit function aliases, keyword matches, legacy mappings and project packs without editing the package. Set `defaultFunction` to a configured function ID to handle otherwise unclassified requests. JavaScript hosts can pass the same object as `createRouter({ functionCatalog })`. The classifier adds `function`, `sub_function` and `project` to its response and preserves `department` for existing consumers.

```sh
agent-intent-router --pack --function operations --sub-function finance --project monthly-close "Review this month's categories"
agent-intent-router --classify "/sales prepare for an intro"
```

Add project entries such as `"monthly-close": { "function": "operations", "pack": { "scope": "Monthly reconciliation" } }` under `projects`. An explicit function wins and a configured project must belong to it. A matching project pack can override its function and sub-function scope. A project slug supplied by a caller can travel with the packet even before a custom pack exists.

## Typed action registry

`config/tool-catalog.example.json` is a sample registry with 9 domains and 20 actions (routing, dispatch, messages, data, deploys, billing, people, docs and machines). It shows how a team can put hundreds of internal APIs behind one contract, so an agent sees a short, typed, scoped list instead of guessing at scripts.

Each action declares:

| Field | Values |
| --- | --- |
| `description` | One plain sentence. |
| `risk` | `read`, `write`, `outward`, `spend` or `destructive`. Older catalogs that say `external` are read as `outward`. |
| `requires_gate` | `true` or `false`. `outward`, `spend` and `destructive` actions must be gated. |
| `execution_tier` | `t0_deterministic` (no model), `t1_fast` or `t2_think`. |
| `inputSchema` | A typed object schema with defaults, enums and required fields. |
| `functions` | Optional list of functions allowed to see the action. |
| `handler` | Optional path to the script behind the action, used by the drift audit. |

The registry refuses `model` fields and concrete model names anywhere in an action. Callers name a tier, and the host picks the model at run time.

```js
import { createToolCatalog } from './src/index.js'
import catalog from './config/tool-catalog.example.json' with { type: 'json' }

const tools = createToolCatalog(catalog)
tools.list({ function: 'build' })                       // scoped list, small enough to inline
tools.check('dispatch.spawn', { task: 'Fix the bug' })  // { ok: true, value: { task, mode: 'fast' } }
tools.evaluate('infra.restart')                         // { allowed: false, held: true, reason: 'destructive tool needs approval' }
tools.scopedPack('build', { maxChars: 2048 })           // one line per action for a prompt
```

- **Validation.** A bad risk, tier, schema, handler or model reference throws when the registry loads.
- **Typed input.** `check` fills defaults, rejects unknown keys and checks types and enums.
- **Fail-closed gate.** `evaluate` lets read-only actions run. Gated and unknown actions are held for approval.
- **Read-size guard.** `checkReadSize` and `guardedRead` refuse to read a file over 60 KB in one piece. They allow it when you give a `startLine` and `endLine`, so one large file cannot flood the working context.

### Drift audit

`auditRegistryDrift(registry, scripts)` compares the registry with the scripts on disk. It lists callable scripts with no registry entry, handlers that point at missing files, and a coverage percentage. Shared libraries opt out with an `@internal` marker near the top (`// @internal` or `# @internal`).

```sh
node src/cli.js --audit-drift ./scripts --registry ./my-registry.json
```

The command exits with code 1 when it finds drift, so it can run in CI.

## Playbook briefs

Playbooks declare the functions they serve in frontmatter:

```md
---
title: Release checklist
functions: [build, operations]
priority: 10
---
```

`compileBriefs(loadPlaybooks(dir))` turns them into one brief per function, at most 2,200 characters each. Playbooks marked `functions: [all]` join every brief. Each playbook gets a fair share of the budget, so one long playbook cannot crowd out the others. Pass the result to `createRouter({ briefs })` and each work packet carries the brief for its function.

## Health and scars

`createHealthLedger({ file })` records action outcomes. An action that fails twice in 24 hours is `degraded`; three failures in a row make it `failing`. A failure code seen twice becomes a scar. `ledger.warning()` returns one short line (at most 320 characters) such as:

```text
Health: homeostasis=failing (1 open); failing=deploy.release(3x); scars=deploy.release:TIMEOUT(3x); Prefer another path or hold these for review.
```

Pass the ledger to `createRouter({ health })`. Work packets and `formatContextPack` then include the warning, so the next agent routes around a broken path.

## Tier-0 short-circuit

`createTier0Router({ registry, handlers, fallback, health })` answers known request shapes with plain code before any model call. Only `t0_deterministic` actions can have a handler. A gated action is held, not run. A request with no match, rejected arguments or a failing handler goes to your fallback, and the failure is recorded in the health ledger.

```js
const tier0 = createTier0Router({
  registry: tools,
  fallback: async text => askYourModel(text),
  handlers: {
    'deploy.status': { match: /^status of ([\w-]+)$/i, args: m => ({ service: m[1] }), run: ({ service }) => lookUp(service) }
  }
})
await tier0.route('status of billing-api')  // { tier: 't0_deterministic', action: 'deploy.status', tokens: 0, result }
```

## Connecting with sibling tools

- [Agent Engine](https://github.com/mohd-km/agent-engine) accepts a packet's `objective` and `tier` as a job's `prompt` and `mode`. Pass the packet's scoped context as part of the prompt with `hasContext: true` only when your host has permission to share it.
- [MCP Connector Hub](https://github.com/mohd-km/mcp-connector-hub) uses `hub_tools({connector})` for discovery, then `hub_call({connector, tool, arguments})` for execution. In your host, map a work packet's `route.tools[].id` to your connector ID and tool name, and confirm the discovered schema before calling.
- [Memory Hub](https://github.com/mohd-km/memory-hub) can provide an authorized continuation. Run `hub-track context-handoff cli "<context-id>" "Review the follow-up"`, then pass the returned brief to `agent-intent-router --pack --function build --project sample` as the request argument.

[MIT license](LICENSE).
