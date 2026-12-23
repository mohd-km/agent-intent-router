const wrapper = /^(?:\[Task handoff\][^]*?\n[ \t]*Brief:|Instruction from [^\n]+ \([^\n]*\bmode=[^\n)]+\):|(?:Task|Request|Brief):)\s*/i
const routingPrefix = /^(?:(?:engine|agent|provider|mode|tier|effort|node|machine)\s*:\s*[\w-]+\s*[.!?;\n]|(?:fast|think|auto) mode\s*:)\s*/i
const courtesy = /^(?:please|(?:can|could|would|will) you|help me(?: to)?)[\s,]+/i
const transform = /^(?:translate|summari[sz]e|paraphrase|rewrite|rephrase|sort|alphabeti[sz]e|count|format|reformat|convert|spell|repeat|lowercase|uppercase)\b/i
const direct = /^(?:explain|define|describe|what (?:is|are|does|do)|why (?:is|are|does|do)|how (?:does|do))\b/i
const draft = /^(?:draft|write|generate)\b/i
const dependent = /\b(?:and then|then|followed by|after that)\b/i
const sensitive = /\b(?:medical|dosage|diagnos\w*|legal advice|legal obligations|tax advice|investment advice|financial advice|security incident)\b/i
const toolOperation = /\b(?:using|via|with) (?:the )?(?:shell|terminal|browser|chrome|git|mcp)\b/i
const execution = /(?:\b(?:and|then)|;)[ ,]+(?:use|open|run|execute|send|email|message|post|publish|upload|save|delete|deploy|check|search|browse|update|edit|commit|buy|book|submit|call)\b/i
const external = /\b(?:latest|current|live|attached|attachment|(?:my|our) (?:files?|documents?|reports?|emails?|notes?|tasks?|messages?|calendar|inbox)|(?:the|this|that) (?:file|document|spreadsheet|attachment|webpage|website|screenshot)|(?:using|via|in) (?:the |my )?(?:shell|terminal|browser|chrome)|sign[ -]?in|log[ -]?in)\b|https?:\/\/|(?:^|\s)(?:\.{0,2}\/|~\/)\S|\b[\w-]+\.(?:pdf|docx?|xlsx?|csv|json|md|js|ts|py)\b/i
const artifact = /\b(?:source code|code|function|script|tests?|workbook|spreadsheet|file|directory|database|website|application|an? app)\b/i

export function cleanRequest(text, aliases) {
  let request = text.trim()
  let explicit = null
  let requiresAgent = false
  let forceThink = false
  while (request) {
    const prefix = wrapper.exec(request) ?? routingPrefix.exec(request) ?? courtesy.exec(request)
    if (prefix) {
      requiresAgent ||= /^(?:engine|agent|provider|node|machine)\s*:/i.test(prefix[0])
      forceThink ||= /^(?:(?:mode|tier|effort)\s*:\s*think|think mode\s*:)/i.test(prefix[0])
      request = request.slice(prefix[0].length).trimStart()
      continue
    }
    const directive = /^(?:\/([a-z][a-z-]+)(?=\s|$)|([a-z][a-z-]+)\s*:)\s*/i.exec(request)
    const tag = directive && aliases.get((directive[1] ?? directive[2]).toLowerCase())
    if (!tag || explicit) break
    explicit = tag
    request = request.slice(directive[0].length)
  }
  return { request, explicit, requiresAgent, forceThink }
}

export function planRequest(request, item, { requiresAgent, forceThink }) {
  // A colon followed by whitespace or a block starts pasted input for transformations.
  const delimiter = /:\s+|\n\s*(?:[-*•] |\d+[.)] |>|\x60{3})/
  const inlineExtract = /^extract\b/i.test(request) && delimiter.test(request)
  const isTransform = inlineExtract || (transform.test(request) && !/^sort (?:it|this|that|things) out\b/i.test(request))
  const instruction = isTransform ? request.split(delimiter, 1)[0] : request
  const lines = request.match(/\n\s*(?:[-*•] |\d+[.)] )/g)?.length ?? 0
  const hasContext = Array.isArray(item?.context) ? item.context.some(Boolean) : Boolean(item?.context)
  const bounded = request.length <= 2400 && lines <= 20
  const short = request.length <= 600 && request.split(/\s+/).length <= 35
  const simple = bounded && !requiresAgent && !hasContext && !item?.attachments?.length
    && !sensitive.test(instruction) && !external.test(instruction)
    && !dependent.test(instruction) && !execution.test(instruction)
    && !(inlineExtract && toolOperation.test(instruction))
    && ((isTransform && !artifact.test(instruction)) ||
      (short && (direct.test(instruction) || (draft.test(instruction) && !artifact.test(instruction)))))
  return { instruction, tier: simple && !forceThink ? 'fast' : 'think', simple_llm_only: simple && !forceThink }
}
