'use strict';
/* Ways to reach a model or an agent. Each returns ask({system, prompt, schema, vars}) => Promise<string>. */
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');

const MAX_TOKENS = 16000, MAX_REPLY = 200000, RETRIES = 2, RETRY_MS = 1000;
// FatalError stops the whole run: the next question would fail the same way.
class FatalError extends Error {}

const claudeClients = new Map();
async function claudeClient(baseURL, timeout) {
  const key = `${baseURL || ''}|${timeout}`;
  if (!claudeClients.has(key)) {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    claudeClients.set(key, { Anthropic, client: new Anthropic({ timeout, ...(baseURL ? { baseURL } : {}) }) });
  }
  return claudeClients.get(key);
}
function claude({ model, effort, baseURL, timeoutMs }, usage) {
  return async ({ system, prompt, schema }) => {
    const { Anthropic, client } = await claudeClient(baseURL, timeoutMs);
    const output = { ...(effort ? { effort } : {}), ...(schema ? { format: { type: 'json_schema', schema } } : {}) };
    let reply;
    try {
      reply = await client.messages.create({ model, max_tokens: MAX_TOKENS, ...(system ? { system } : {}), ...(Object.keys(output).length ? { output_config: output } : {}), messages: [{ role: 'user', content: prompt }] });
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new FatalError('Claude refused the sign-in. Run "ant auth login", or set ANTHROPIC_API_KEY.');
      if (e instanceof Anthropic.NotFoundError) throw new FatalError(`Claude doesn't know the model "${model}".`);
      if (e instanceof Anthropic.BadRequestError) throw new FatalError(`Claude rejected the request: ${e.message}`);
      if (e instanceof Anthropic.APIError) throw new Error(`Claude had an error: ${e.message}`);
      throw new FatalError(`Claude isn't set up: ${e.message}`);
    }
    usage.add(reply.usage);
    if (reply.stop_reason === 'refusal') throw new Error('Claude declined this request.');
    if (reply.stop_reason === 'max_tokens') throw new Error('The reply was cut off.');
    return reply.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
  };
}

const ENV = /\$\{([A-Z][A-Z0-9_]*)\}/g;
const withEnv = text => text.replace(ENV, (_, name) => {
  if (!process.env[name]) throw new FatalError(`The environment variable ${name} isn't set.`);
  return process.env[name];
});
// Env variables are filled in first, so a question or an answer can never pull one in.
function fill(value, vars) {
  if (typeof value === 'string') return withEnv(value).replace(/\{\{(\w+)\}\}/g, (all, name) => (name in vars ? String(vars[name]) : all));
  if (Array.isArray(value)) return value.map(v => fill(v, vars));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, vars)]));
  return value;
}
const pick = (data, path) => path.split('.').reduce((v, key) => (v === null || v === undefined ? undefined : v[key]), data);
const wait = ms => new Promise(r => setTimeout(r, ms));

function http({ url, headers = {}, body, answerPath, timeoutMs }) {
  const send = async vars => fetch(withEnv(url), {
    method: 'POST', redirect: 'error', // a redirect could carry the headers, and any key in them, to another site
    headers: { 'content-type': 'application/json', ...fill(headers, {}) }, body: JSON.stringify(fill(body, vars)), signal: AbortSignal.timeout(timeoutMs),
  });
  return async ({ vars }) => {
    const all = { id: randomUUID(), ...vars };
    let res;
    for (let tries = 0; ; tries++) {
      try { res = await send(all); } catch (e) {
        if (e instanceof FatalError) throw e;
        throw new Error(e.name === 'TimeoutError' ? `Your agent didn't answer within ${timeoutMs / 1000} seconds.` : `Couldn't reach your agent: ${(e.cause && e.cause.message) || e.message}`);
      }
      if (![429, 503].includes(res.status) || tries === RETRIES) break;
      await wait(RETRY_MS * 2 ** tries);
    }
    if (res.status === 401 || res.status === 403) throw new FatalError(`Your agent refused the sign-in (${res.status}). Check the headers in the settings file.`);
    if (!res.ok) throw new Error(`Your agent returned an error (${res.status}).`);
    const text = await res.text();
    if (!answerPath) return text.trim().slice(0, MAX_REPLY);
    let data;
    try { data = JSON.parse(text); } catch { throw new FatalError('Your agent didn\'t return JSON. Remove "answerPath" if it returns plain text.'); }
    const answer = pick(data, answerPath);
    if (typeof answer !== 'string') throw new FatalError(`Your agent's reply has no text at "${answerPath}". It has: ${Object.keys(data || {}).join(', ') || 'nothing'}.`);
    return answer.trim().slice(0, MAX_REPLY);
  };
}

const WINDOWS = process.platform === 'win32';
// Stops the program and anything it started, and lets go of its output so nothing keeps this tool waiting.
function stop(child) {
  try { if (WINDOWS) child.kill('SIGKILL'); else process.kill(-child.pid, 'SIGKILL'); } catch { /* it had already ended */ }
  for (const s of [child.stdin, child.stdout, child.stderr]) s.destroy();
}
// Runs a program with the prompt on its input and reads the reply from its output. No shell is involved.
function command({ command: [program, ...args], timeoutMs, folder }) {
  return ({ system, prompt }) => new Promise((resolve, reject) => {
    const child = spawn(program, args, { cwd: folder, stdio: ['pipe', 'pipe', 'pipe'], detached: !WINDOWS });
    let out = '', err = '';
    // our own timer: spawn's keeps running for the full time when the program doesn't exist
    const timer = setTimeout(() => {
      stop(child);
      reject(new Error(`"${program}" was stopped after ${timeoutMs / 1000} seconds.`));
    }, timeoutMs);
    child.stdout.setEncoding('utf8').on('data', d => { if (out.length < MAX_REPLY) out += d; });
    child.stderr.setEncoding('utf8').on('data', d => { if (err.length < 2000) err += d; });
    child.on('error', e => { clearTimeout(timer); reject(new FatalError(e.code === 'ENOENT' ? `Can't find the program "${program}".` : `Couldn't run "${program}": ${e.message}`)); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve(out.trim());
      else reject(new Error(`"${program}" failed: ${(err || out).trim().slice(0, 300) || `code ${code}`}`));
    });
    child.stdin.on('error', () => {}); // the program closed early; 'close' reports why
    child.stdin.end(system ? `${system}\n\n${prompt}` : prompt);
  });
}

function meter() {
  let total = { calls: 0, input: 0, output: 0 };
  return { add: u => { total = { calls: total.calls + 1, input: total.input + (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), output: total.output + (u.output_tokens || 0) }; }, read: () => total };
}
const MAKERS = { claude, http, command };
const connect = (settings, usage = meter()) => MAKERS[settings.type](settings, usage);

module.exports = { connect, meter, FatalError };
