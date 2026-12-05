import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { test } from 'node:test'
import { createProvider, createRouter } from '../src/index.js'

async function localServer(t, handler) {
  const server = createServer(handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => {
    server.close(resolve)
    server.closeAllConnections()
  }))
  return 'http://127.0.0.1:' + server.address().port
}

test('HTTP adapters accept OpenAI-compatible and Ollama responses', async t => {
  const requests = []
  const baseUrl = await localServer(t, async (request, response) => {
    let json = ''
    for await (const chunk of request) json += chunk
    const body = JSON.parse(json)
    requests.push({ path: request.url, authorization: request.headers.authorization, body })
    const content = '{"departments":["research",null]}'
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify(request.url === '/api/chat'
      ? { message: { content } } : { choices: [{ message: { content } }] }))
  })
  const tasks = [{ text: 'Example A' }, { text: 'Example B' }]
  const api = createProvider('api', { baseUrl: baseUrl + '/v1', model: 'test-model', apiKey: 'fixture' })
  const ollama = createProvider('ollama', { baseUrl, model: 'test-model' })
  assert.deepEqual(await api.classify(tasks), ['research', null])
  assert.deepEqual(await ollama.classify(tasks), ['research', null])
  assert.deepEqual(requests.map(request => request.path), ['/v1/chat/completions', '/api/chat'])
  assert.deepEqual(requests.map(request => request.authorization), ['Bearer fixture', undefined])
  assert.equal(requests[1].body.stream, false)
  assert.equal(requests[0].body.messages[0].role, 'system')
  assert.deepEqual(JSON.parse(requests[0].body.messages[1].content), tasks)
})

test('HTTP fallback times out and provider config rejects insecure remote URLs', async t => {
  const baseUrl = await localServer(t, () => {})
  const provider = createProvider('api', { baseUrl, model: 'test-model', timeout: 30 })
  await assert.rejects(provider.classify([]), { name: 'TimeoutError' })
  assert.throws(() => createProvider('api', { baseUrl: 'http://example.test', model: 'test-model' }), /HTTPS/)
  assert.throws(() => createProvider('ollama'), /ROUTER_MODEL/)
  assert.throws(() => createProvider('unknown'), /Unknown provider/)
})

test('CLI adapters use no shell, a private working directory and stdin', { skip: process.platform === 'win32' }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'intent-provider-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const fixture = `#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
const name = path.basename(process.argv[1]);
const args = process.argv.slice(2);
const input = fs.readFileSync(0, 'utf8');
if (!process.cwd().includes('intent-router-cli-') || process.env.ROUTER_API_KEY ||
    args.some(arg => arg.includes('fixture task')) || !input.includes('fixture task')) process.exit(2);
if (name === 'claude' && !args.includes('--strict-mcp-config')) process.exit(3);
if (name === 'codex' && !args.includes('read-only')) process.exit(4);
if (name === 'gemini') {
  const settings = JSON.parse(fs.readFileSync(process.env.GEMINI_CLI_SYSTEM_SETTINGS_PATH, 'utf8'));
  if (!args.includes('plan') || settings.hooksConfig.enabled !== false) process.exit(5);
}
console.log('{"departments":["eng"]}');
`
  const originalPath = process.env.PATH
  const originalKey = process.env.ROUTER_API_KEY
  process.env.PATH = directory + delimiter + originalPath
  process.env.ROUTER_API_KEY = 'fixture'
  t.after(() => {
    process.env.PATH = originalPath
    if (originalKey === undefined) delete process.env.ROUTER_API_KEY
    else process.env.ROUTER_API_KEY = originalKey
  })
  for (const name of ['claude', 'codex', 'gemini']) {
    await writeFile(join(directory, name), fixture, { mode: 0o700 })
    const errors = []
    const result = await createRouter({ provider: name, dataDir: directory, onError: error => errors.push(error.message) })
      .classify('fixture task')
    assert.equal(result.department, 'eng', name + ': ' + errors.join(', '))
    assert.equal(result.source, 'model')
  }
})
