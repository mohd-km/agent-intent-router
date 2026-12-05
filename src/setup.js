import { writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { createProvider, providerNames } from './providers.js'

async function configure() {
  let name = 'mock'
  let baseUrl = ''
  let model = ''
  if (stdin.isTTY && !process.argv.includes('--defaults')) {
    const prompt = createInterface({ input: stdin, output: stdout })
    try {
      console.log('Optional fallback for requests the rules cannot classify.')
      console.log('Available providers: ' + providerNames.join(', '))
      const answer = await prompt.question('Provider [mock]: ')
      name = answer.trim().toLowerCase() || name
      if (name === 'api' || name === 'ollama') {
        baseUrl = (await prompt.question('Base URL' + (name === 'ollama' ? ' [local Ollama]' : '') + ': ')).trim()
        model = (await prompt.question('Model ID: ')).trim()
      } else if (['claude', 'codex', 'gemini'].includes(name)) {
        model = (await prompt.question('Model ID [CLI default]: ')).trim()
      }
    } finally {
      prompt.close()
    }
  }

  createProvider(name, { baseUrl, model })
  const dotenv = [
    'ROUTER_PROVIDER=' + name,
    'ROUTER_BASE_URL=' + JSON.stringify(baseUrl),
    'ROUTER_MODEL=' + JSON.stringify(model),
    '# Set the API key here or in the environment if your endpoint requires one.',
    'ROUTER_API_KEY=',
    ''
  ].join('\n')
  try {
    await writeFile('.env', dotenv, { flag: 'wx', mode: 0o600 })
    console.log('Saved .env with provider ' + name + '. Try npm run demo.')
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    console.log('.env already exists. Edit it to change providers.')
  }
}

configure().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
