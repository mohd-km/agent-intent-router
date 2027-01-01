const FUNCTIONS = [
  {
    id: 'build',
    label: 'Build',
    prefix: '/build',
    aliases: ['/eng', '/design', '/devops', '/code', 'engineering', 'design'],
    color: '#0f766e',
    domain: 'Engineering & Visual Simplicity',
    defaults: 'worktree: true · prefer: code_heavy · check: 390px + 1280px',
    slice: 'Release checklist, Software QA',
    budget: '1,380 tok (vs 5,200 full · 73% saved)',
    playbooks: ['rapid_fullstack_scaffolding.md', 'software_qa_e2e.md'],
    keywords: ['fix', 'bug', 'test', 'deploy', 'cloudflare', 'vercel', 'script', 'api', 'refactor', 'code', 'git', 'build', 'ui', 'css', 'layout', 'mobile', 'favicon', 'responsive']
  },
  {
    id: 'research',
    label: 'Research',
    prefix: '/research',
    aliases: ['/study', '/learn', '/analysis'],
    color: '#1d4ed8',
    domain: 'Reality & Epistemology',
    defaults: 'read_only: true · prefer: long_context',
    slice: 'Research brief, Source checks',
    budget: '1,120 tok (vs 5,200 full · 78% saved)',
    playbooks: ['deep_research_synthesis.md', 'source_verification.md'],
    keywords: ['paper', 'arxiv', 'compare', 'literature', 'study', 'benchmark', 'analyze', 'research', 'crawl']
  },
  {
    id: 'ops',
    label: 'Ops & Finance',
    prefix: '/ops',
    aliases: ['/finance', '/legal', '/admin', '/billing', 'finance', 'legal'],
    color: '#b45309',
    domain: 'Systems, Risk & Downside Protection',
    defaults: 'approval_gate: spend|infra · zero_decimals',
    slice: 'Monthly reconciliation, Reminders',
    budget: '1,240 tok (vs 5,200 full · 76% saved)',
    playbooks: ['unit_economics_reconciliation.md', 'contract_review_checklist.md'],
    keywords: ['invoice', 'tax', 'budget', 'revenue', 'margin', 'cost', 'pricing', 'expense', 'pay', 'reconcile', 'contract', 'nda', 'clause', 'dns', 'server', 'systemd', 'sync', 'backup', 'cron', 'uptime']
  },
  {
    id: 'network',
    label: 'Network',
    prefix: '/network',
    aliases: ['/sales', '/crm', '/people', '/outreach', 'sales'],
    color: '#be123c',
    domain: 'Relationships & Asymmetric Leverage',
    defaults: 'approval_gate: outward · voice: human',
    slice: 'People directory, Customer reply',
    budget: '1,090 tok (vs 5,200 full · 79% saved)',
    playbooks: ['outreach_messaging.md', 'b2b_enrichment.md'],
    keywords: ['lead', 'founder', 'apollo', 'email', 'outreach', 'pitch', 'crm', 'intro', 'referral', 'prospect', 'contact', 'meeting']
  },
  {
    id: 'content',
    label: 'Content',
    prefix: '/content',
    aliases: ['/marketing', '/writing', '/blog', '/comms', 'marketing'],
    color: '#7c3aed',
    domain: 'Storytelling & Signal',
    defaults: 'voice: human · zero_slop: true',
    slice: 'Plain writing, Storytelling',
    budget: '980 tok (vs 5,200 full · 81% saved)',
    playbooks: ['human_writing.md', 'storytelling.md'],
    keywords: ['blog', 'essay', 'post', 'linkedin', 'launch', 'copy', 'newsletter', 'campaign', 'readme', 'article']
  },
  {
    id: 'health',
    label: 'Health & Life',
    prefix: '/health',
    aliases: ['/personal', '/fitness', '/medical', '/life', 'personal'],
    color: '#047857',
    domain: 'Attention & Longevity',
    defaults: 'privacy: strict · no_layer2_llm',
    slice: 'Health log, Shopping preferences',
    budget: '940 tok (vs 5,200 full · 82% saved)',
    playbooks: ['google_tasks_reminders.md', 'shopping_preferences.md'],
    keywords: ['grocery', 'milk', 'olive oil', 'flight', 'doctor', 'gym', 'workout', 'sleep', 'remind', 'shopping', 'order', 'dinner']
  }
];

const TOOL_DOMAINS = [
  { id: 'cloud_devops', name: 'Cloud, Hosting & DevOps', keywords: ['deploy', 'cloudflare', 'vercel', 'dns', 'git', 'server', 'fix', 'bug', 'test', 'build'], mcp: ['cloudflare', 'github'], cli: ['wrangler', 'vercel', 'gh', 'git'], guide: 'router --tool "deploy" -> native gh / wrangler CLI' },
  { id: 'hyperlocal_commerce', name: 'Hyperlocal & Commerce', keywords: ['grocery', 'price', 'compare', 'olive oil', 'milk', 'food', 'order', 'delivery', 'store', 'medicine'], mcp: ['instamart', 'bigbasket', 'zepto', 'google-maps'], cli: ['quick-commerce-compare.cjs'], guide: 'mcp_tools(connector="instamart"|"bigbasket") -> compare basket' },
  { id: 'contacts_crm', name: 'Contacts & CRM', keywords: ['customer', 'account', 'email', 'crm', 'company', 'reply', 'ticket'], mcp: ['crm', 'helpdesk'], cli: ['contact-lookup.js'], guide: 'mcp_tools(connector="crm") -> look up, then draft a reply for approval' },
  { id: 'web_research', name: 'Web & Deep Research', keywords: ['paper', 'arxiv', 'research', 'crawl', 'literature', 'benchmark', 'study', 'analyze', 'scrape'], mcp: ['arxiv', 'tavily', 'firecrawl', 'reddit'], cli: ['fast-web-extractor.py'], guide: 'mcp_tools(connector="arxiv"|"tavily") -> structured notes' },
  { id: 'design_ui', name: 'Visual & Frontend QA', keywords: ['ui', 'css', 'layout', 'mobile', 'favicon', 'logo', 'responsive', 'design'], mcp: ['chrome-devtools-mcp'], cli: ['playwright-verify.cjs'], guide: 'Check 1280px + 390px rendered screenshots via Playwright MCP' },
  { id: 'finance_ops', name: 'Finance & Documents', keywords: ['invoice', 'tax', 'budget', 'margin', 'reconcile', 'contract', 'nda', 'clause'], mcp: ['google-sheets', 'notion'], cli: ['reconcile-csv.py'], guide: 'Load sheet via API and flag variance > 1%' }
];

const TOOL_META = {
  cloud_devops: { tier: 't1_fast', risk: 'outward', gated: true },
  hyperlocal_commerce: { tier: 't1_fast', risk: 'spend', gated: true },
  contacts_crm: { tier: 't1_fast', risk: 'outward', gated: true },
  web_research: { tier: 't2_think', risk: 'read', gated: false },
  design_ui: { tier: 't1_fast', risk: 'read', gated: false },
  finance_ops: { tier: 't2_think', risk: 'write', gated: true }
};

const BASE_SCARS = [
  { id: 'check-001', domain: 'all', cls: 'false_green', rule: 'Never report done, fixed, sent, or live without destination readback (file check, passing test, or live response check).' },
  { id: 'check-002', domain: 'build', cls: 'destructive_shell', rule: 'Never run blanket process kills or push directly to main; stop exact process IDs and merge through a pull request.' },
  { id: 'check-003', domain: 'build', cls: 'shallow_verify', rule: 'Never treat HTTP 200 alone as proof; inspect the live payload, freshness timestamp, or log output.' },
  { id: 'check-004', domain: 'ops', cls: 'timezone_drift', rule: 'Convert timestamps explicitly between server UTC and local user timezone before scheduling reminders.' },
  { id: 'check-005', domain: 'all', cls: 'token_waste', rule: 'Use zero-token local scripts and APIs for reads instead of multi-turn agent loops.' },
  { id: 'check-006', domain: 'network', cls: 'browser_loop', rule: 'Check known login-gated or blocked portal rules before launching a browser automation session.' }
];

const RECURRING_CORRECTIONS = [
  { id: 'check-007', domain: 'build', cls: 'recurring_correction', repeats: 3, rule: 'Always verify the preview URL at 390px and 1280px before merging a release branch.' },
  { id: 'check-008', domain: 'ops', cls: 'recurring_correction', repeats: 2, rule: 'Send failed background sync alerts to the incident channel with the job ID.' }
];

const SAMPLES = [
  { label: 'Fix login bug & run tests', text: 'Fix the login retry bug and run unit tests before deploying to Cloudflare' },
  { label: 'Status of a service (Tier 0)', text: 'status of billing-api' },
  { label: 'Draft a customer reply', text: 'Look up the customer account in the CRM and draft a reply about ticket 204' },
  { label: 'Reconcile monthly invoices', text: 'Reconcile monthly invoice totals and check variance against budget' },
  { label: 'Compare grocery prices', text: 'Compare prices for extra virgin olive oil and milk across grocery stores' },
  { label: 'Search arXiv papers', text: 'Search recent arXiv papers on speculative decoding and benchmark latency' },
  { label: 'Ambiguous follow-up note', text: 'Can you look into the thing we discussed yesterday afternoon and tidy it up?' }
];

// Tier 0: known request shapes answered by plain code, before any model call.
const TIER0_HANDLERS = [
  { action: 'deploy.status', pattern: /^(?:status|health) of ([\w-]+)$/i, answer: m => `${m[1]} is live on release 42, healthy for 6 days` },
  { action: 'billing.invoice', pattern: /^(?:show|fetch) invoice ([\w-]+)$/i, answer: m => `Invoice ${m[1]}: paid, INR 18,400` }
];

// Health ledger sample: one action keeps timing out, so routing prompts carry a warning.
const HEALTH = { action: 'deploy.release', failures: 3, code: 'TIMEOUT' };
const HEALTH_FUNCTIONS = ['build', 'ops'];

// Registry sample: 9 domains, 20 typed actions, every script covered or marked internal.
const REGISTRY = { domains: 9, actions: 20, coverage: 100, internal: 2 };

// Department brief sizes compiled from playbook frontmatter (limit 2,200 characters).
const BRIEF_CHARS = { build: 516, research: 402, ops: 781, network: 468, content: 390, health: 355 };

function tier0(text) {
  const clean = String(text || '').trim();
  for (const h of TIER0_HANDLERS) {
    const m = h.pattern.exec(clean);
    if (m) return { action: h.action, answer: h.answer(m) };
  }
  return null;
}

function healthWarning(fnId) {
  if (!HEALTH_FUNCTIONS.includes(fnId)) return '';
  return `Health: homeostasis=failing (1 open); failing=${HEALTH.action}(${HEALTH.failures}x); scars=${HEALTH.action}:${HEALTH.code}(${HEALTH.failures}x)`;
}

let scarsPromoted = false;

const inputEl = document.getElementById('router-input');
const routeBtn = document.getElementById('route-btn');
const sampleChipsEl = document.getElementById('sample-chips');
const deptGridEl = document.getElementById('dept-grid');
const packOutputEl = document.getElementById('pack-output');
const toolOutputEl = document.getElementById('tool-output');
const layerBadgeEl = document.getElementById('layer-badge');
const packBadgeEl = document.getElementById('pack-badge');
const toolLatencyBadgeEl = document.getElementById('tool-latency-badge');
const flowRouteBadgeEl = document.getElementById('flow-route-badge');
const scarListEl = document.getElementById('scar-list');
const scarCandidatesEl = document.getElementById('scar-candidates');
const scarCountBadgeEl = document.getElementById('scar-count-badge');
const promoteScarsBtn = document.getElementById('promote-scars-btn');

function activeScars() {
  return scarsPromoted ? [...BASE_SCARS, ...RECURRING_CORRECTIONS] : [...BASE_SCARS];
}

function matchScars(text, fnId, limit = 4) {
  const lower = String(text || '').toLowerCase();
  const scored = [];
  activeScars().forEach((scar, idx) => {
    let score = 0;
    if (fnId && scar.domain === fnId) score += 4;
    else if (scar.domain === 'all') score += 2;
    const words = scar.cls.replace(/_/g, ' ').split(/\s+/).filter((w) => w.length > 3);
    if (words.some((w) => lower.includes(w))) score += 2;
    if (score > 0) scored.push({ score, idx, scar });
  });
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored.slice(0, limit).map((s) => s.scar);
}

function classify(text) {
  const clean = String(text || '').trim();
  const lower = clean.toLowerCase();
  const t0 = tier0(clean);
  if (t0) {
    const fn = FUNCTIONS.find((f) => f.id === 'ops');
    return { fn, layer: 0, aliasUsed: null, reason: `Tier 0: ${t0.action} answered by code · ${t0.answer}`, latency: 'Code, 0 tokens', tokens: 0, matched: [], t0 };
  }

  for (const fn of FUNCTIONS) {
    if (lower.startsWith(fn.prefix + ' ') || lower === fn.prefix || lower.startsWith(fn.id + ':')) {
      return { fn, layer: 1, aliasUsed: null, reason: `Canonical directive (${fn.prefix})`, latency: 'Rule match', tokens: 0, matched: [fn.prefix] };
    }
    for (const alias of fn.aliases) {
      if (lower.startsWith(alias + ' ') || lower === alias || lower.startsWith(alias + ':')) {
        return { fn, layer: 1, aliasUsed: alias, reason: `Legacy alias ${alias} -> canonical ${fn.id}`, latency: 'Rule match', tokens: 0, matched: [alias] };
      }
    }
  }

  let best = null;
  let bestHits = [];
  for (const fn of FUNCTIONS) {
    const hits = fn.keywords.filter((kw) => lower.includes(kw));
    if (hits.length > bestHits.length) {
      best = fn;
      bestHits = hits;
    }
  }
  if (best && bestHits.length > 0) {
    return { fn: best, layer: 1, aliasUsed: null, reason: `Matched signals: ${bestHits.slice(0, 3).join(', ')}`, latency: 'Rule match', tokens: 0, matched: bestHits };
  }

  const fallbackFn = FUNCTIONS.find((f) => f.id === 'ops');
  return {
    fn: fallbackFn,
    layer: 2,
    aliasUsed: null,
    reason: 'Ambiguous prompt -> queued Layer 2 fast-model fallback (cached @ 0.84 confidence)',
    latency: 'Sample model decision',
    tokens: 95,
    matched: []
  };
}

function routeTools(text) {
  const lower = String(text || '').toLowerCase();
  let best = TOOL_DOMAINS[0];
  let bestScore = 0;
  let bestHits = [];
  for (const dom of TOOL_DOMAINS) {
    const hits = dom.keywords.filter((kw) => lower.includes(kw));
    if (hits.length > bestScore) {
      best = dom;
      bestScore = hits.length;
      bestHits = hits;
    }
  }
  return { domain: best, hits: bestHits, latency: bestScore > 0 ? '0.03 ms' : '0.04 ms' };
}

function renderSamples() {
  sampleChipsEl.innerHTML = '';
  SAMPLES.forEach((s) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sample-chip';
    btn.textContent = s.label;
    btn.addEventListener('click', () => {
      inputEl.value = s.text;
      runRouter();
    });
    sampleChipsEl.appendChild(btn);
  });
}

function renderScarSection(matchedScars) {
  const all = activeScars();
  scarCountBadgeEl.textContent = `${all.length} active rules`;
  scarCountBadgeEl.className = scarsPromoted ? 'result-badge is-ok' : 'result-badge';
  promoteScarsBtn.textContent = scarsPromoted ? 'Reset promotion demo' : 'Promote recurring corrections';

  scarListEl.innerHTML = matchedScars.map((s) => `
    <li class="scar-item ${s.cls === 'recurring_correction' ? 'is-promoted' : ''}">
      <span class="mini-tag ${s.domain === 'all' ? '' : 'tag-teal'}">${s.id} · ${s.domain}</span>
      <span>${s.rule}</span>
    </li>
  `).join('');

  scarCandidatesEl.innerHTML = RECURRING_CORRECTIONS.map((c) => `
    <div class="scar-cand ${scarsPromoted ? 'is-graduated' : ''}">
      <div class="scar-cand-top">
        <span class="mini-tag">${c.domain}</span>
        <span class="scar-cand-status">${scarsPromoted ? 'Added (' + c.id + ')' : 'Seen ' + c.repeats + 'x · Ready'}</span>
      </div>
      <div class="scar-cand-rule">${c.rule}</div>
    </div>
  `).join('');
}

function runRouter() {
  const text = inputEl.value;
  const cls = classify(text);
  const tr = routeTools(text);
  const scars = matchScars(text, cls.fn.id, 4);

  deptGridEl.innerHTML = FUNCTIONS.map((f) => {
    const active = f.id === cls.fn.id;
    return `
      <div class="dept-pill ${active ? 'is-active' : ''}" style="--dept-color:${f.color}">
        <span class="dept-dot"></span>
        <span>${f.label}</span>
        <span class="dept-prefix">${f.prefix}</span>
      </div>
    `;
  }).join('');

  if (cls.layer === 0) {
    layerBadgeEl.textContent = 'Tier 0 · Answered by code, no model';
    layerBadgeEl.className = 'result-badge is-ok';
    flowRouteBadgeEl.textContent = `Tier 0 · ${cls.t0.action} · 0 tokens`;
  } else if (cls.layer === 1) {
    layerBadgeEl.textContent = cls.aliasUsed
      ? `Layer 1 · Alias ${cls.aliasUsed} -> ${cls.fn.id}`
      : `Layer 1 · Deterministic (${cls.latency})`;
    layerBadgeEl.className = 'result-badge is-ok';
    flowRouteBadgeEl.textContent = cls.aliasUsed
      ? `Alias ${cls.aliasUsed} -> ${cls.fn.label} -> ${tr.domain.name}`
      : `${cls.fn.label} via Layer 1 (${cls.latency}) -> ${tr.domain.name}`;
  } else {
    layerBadgeEl.textContent = 'Layer 2 · Saved or sample model decision';
    layerBadgeEl.className = 'result-badge is-warn';
    flowRouteBadgeEl.textContent = `No wording match · review the sample decision (${cls.fn.label})`;
  }
  packBadgeEl.textContent = cls.aliasUsed ? `${cls.aliasUsed} -> ${cls.fn.id}` : cls.fn.id;
  toolLatencyBadgeEl.textContent = tr.latency;

  document.getElementById('r-s1-title').textContent = cls.layer === 0 ? 'Tier 0 handler' : (cls.layer === 1 ? cls.fn.label : 'Unclassified');
  document.getElementById('r-s1-sub').textContent = cls.layer === 0 ? cls.t0.action : (cls.aliasUsed ? `alias ${cls.aliasUsed} · rule match` : (cls.layer === 1 ? 'Matched a rule' : 'Check for a saved decision'));
  document.getElementById('r-s2-title').textContent = cls.layer === 2 ? 'Model or saved result' : 'Skipped (Hit)';
  document.getElementById('r-s2-sub').textContent = cls.layer === 2 ? 'Sample saved result' : 'No LLM needed';
  document.getElementById('r-s3-title').textContent = cls.fn.label + ' guides';
  document.getElementById('r-s3-sub').textContent = `${cls.fn.playbooks.length} guides · ${scars.length} checks`;
  document.getElementById('r-s4-title').textContent = tr.domain.name.slice(0, 18);
  document.getElementById('r-s4-sub').textContent = `${tr.latency} · ${tr.domain.mcp.length + tr.domain.cli.length} tools`;

  const s2Rect = document.querySelector('#r-stage-2 rect');
  s2Rect.setAttribute('fill', cls.layer === 2 ? '#fffbeb' : '#ffffff');
  s2Rect.setAttribute('stroke', cls.layer === 2 ? '#d97706' : '#cbd5e1');

  packOutputEl.innerHTML = `
    <div class="kv-row"><span class="kv-key">Decision</span><span class="kv-val">${cls.reason}</span></div>
    <div class="kv-row"><span class="kv-key">Relevant instructions</span><span class="kv-val"><code>${cls.fn.slice}</code></span></div>
    <div class="kv-row"><span class="kv-key">Instruction limit</span><span class="kv-val">${cls.fn.budget}</span></div>
    <div class="kv-row"><span class="kv-key">Worker defaults</span><span class="kv-val"><code>${cls.fn.defaults}</code></span></div>
    <div class="kv-row"><span class="kv-key">Guides supplied</span><span class="kv-val">${cls.fn.playbooks.map((p) => `<span class="mini-tag">${p}</span>`).join(' ')}</span></div>
    <div class="kv-row"><span class="kv-key">Function brief</span><span class="kv-val">${BRIEF_CHARS[cls.fn.id] || 400} of 2,200 characters, compiled from playbook frontmatter</span></div>
    <div class="kv-row"><span class="kv-key">Health warning</span><span class="kv-val">${healthWarning(cls.fn.id) ? `<code>${healthWarning(cls.fn.id)}</code>` : 'All actions healthy'}</span></div>
    <div class="kv-row"><span class="kv-key">Checks for this request</span><span class="kv-val">${scars.map((s) => `<span class="mini-tag tag-teal">${s.id}</span>`).join(' ')}</span></div>
  `;

  toolOutputEl.innerHTML = `
    <div class="kv-row"><span class="kv-key">Capability domain</span><span class="kv-val"><strong>${tr.domain.name}</strong></span></div>
    <div class="kv-row"><span class="kv-key">MCP connectors</span><span class="kv-val">${tr.domain.mcp.map((m) => `<span class="mini-tag tag-teal">${m}</span>`).join(' ')}</span></div>
    <div class="kv-row"><span class="kv-key">Native CLI tools</span><span class="kv-val">${tr.domain.cli.map((c) => `<span class="mini-tag">${c}</span>`).join(' ')}</span></div>
    <div class="kv-row"><span class="kv-key">Execution tier</span><span class="kv-val"><span class="mini-tag">${(TOOL_META[tr.domain.id] || {}).tier || 't1_fast'}</span></span></div>
    <div class="kv-row"><span class="kv-key">Risk and approval</span><span class="kv-val"><span class="mini-tag">${(TOOL_META[tr.domain.id] || {}).risk || 'read'}</span> ${(TOOL_META[tr.domain.id] || {}).gated ? 'Held for approval' : 'Runs without approval'}</span></div>
    <div class="kv-row"><span class="kv-key">Registry drift</span><span class="kv-val">${REGISTRY.actions} actions in ${REGISTRY.domains} domains · ${REGISTRY.coverage}% of scripts covered · ${REGISTRY.internal} internal libraries skipped</span></div>
    <div class="kv-row"><span class="kv-key">Large files</span><span class="kv-val">Read by line range above 60 KB</span></div>
    <div class="kv-row"><span class="kv-key">Invocation guide</span><span class="kv-val"><code>${tr.domain.guide}</code></span></div>
  `;

  renderScarSection(scars);
}

promoteScarsBtn.addEventListener('click', () => {
  scarsPromoted = !scarsPromoted;
  runRouter();
});
routeBtn.addEventListener('click', runRouter);
inputEl.addEventListener('input', runRouter);
inputEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    runRouter();
  }
});

renderSamples();
runRouter();
