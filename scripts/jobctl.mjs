#!/usr/bin/env node
// Local memory + safety CLI for the job-apply agent. Zero dependencies, Node >= 18.
import { readFile, writeFile, mkdir, rename, readdir, appendFile, chmod, copyFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve, join, basename, relative, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { findChrome } from './render-pdf.mjs';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = () => process.env.JOB_AGENT_DATA || join(root, 'data');
const now = () => new Date().toISOString();
const print = value => console.log(JSON.stringify(value, null, 2));

// ---------- storage ----------
export async function load(name, fallback) {
  try { return JSON.parse(await readFile(join(dataDir(), name), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}
async function privateDir(path = dataDir()) {
  await mkdir(path, {recursive:true, mode:0o700});
  if (process.platform !== 'win32') await chmod(path, 0o700);
}
export async function save(name, value) {
  await privateDir();
  const path = join(dataDir(), name), tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(value, null, 2) + '\n', {mode:0o600});
  await rename(tmp, path);
  if (process.platform !== 'win32') await chmod(path, 0o600);
}
export async function history() {
  try {
    const text = await readFile(join(dataDir(), 'applications.jsonl'), 'utf8');
    return text.split('\n').filter(Boolean).map(line => JSON.parse(line));
  } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

// ---------- job identity / duplicate detection ----------
export function canonicalUrl(raw) {
  const url = new URL(String(raw).trim());
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Job URL must be HTTP(S)');
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (/^utm_|^(fbclid|gclid|ref|refid|trackingid|trk|src|source|lipi)$/i.test(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  return url.href;
}
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
export const normalizeEmployer = name => String(name || '').toLowerCase()
  .replace(/\b(inc|llc|ltd|limited|pvt|private|gmbh|corp|corporation|co|plc|technologies|technology)\b\.?/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();

// UUIDs survive aggregator/ATS redirects; numeric IDs stay host/board scoped; requisition IDs are employer scoped.
export function jobKeys(raw, {requisitionId, employer} = {}) {
  const url = new URL(canonicalUrl(raw));
  url.hostname = url.hostname.replace(/^www\./, '');
  url.pathname = url.pathname.replace(/\/(apply|application|confirmation|thank-you)\/?$/, '').replace(/\/$/, '');
  const keys = [`url:${url.href}`];
  const globallyUnique = url.pathname.match(uuid)?.[0] || String(requisitionId || '').match(uuid)?.[0];
  if (globallyUnique) keys.push(`uuid:${globallyUnique.toLowerCase()}`);
  if (/(^|\.)linkedin\.com$/.test(url.hostname)) {
    const id = url.pathname.match(/\/jobs\/view\/(?:[^/]*?-)?(\d+)/)?.[1] || url.searchParams.get('currentJobId');
    if (id) keys.push(`linkedin:${id}`);
  } else if (/^(job-boards|boards)\.greenhouse\.io$/.test(url.hostname)) {
    const board = url.pathname.split('/')[1];
    const id = url.pathname.match(/\/jobs\/(\d+)/)?.[1] || url.searchParams.get('gh_jid');
    if (board && id) keys.push(`greenhouse:${board.toLowerCase()}:${id}`);
  } else if (!['jobs.lever.co', 'jobs.ashbyhq.com'].includes(url.hostname)) {
    const ids = new Set([url.searchParams.get('gh_jid'), url.searchParams.get('jobId'), url.searchParams.get('jobid'),
      url.pathname.match(/(?:\/|-)(\d{5,})\/?$/)?.[1]].filter(Boolean));
    for (const id of ids) keys.push(`host:${url.hostname}:${String(id).toLowerCase()}`);
  }
  if (employer && requisitionId) keys.push(`req:${normalizeEmployer(employer)}:${String(requisitionId).trim().toLowerCase()}`);
  return keys;
}

export function findDuplicates(target, known) {
  const keys = new Set(jobKeys(target.url, target));
  return known.filter(entry => jobKeys(entry.url, entry).some(key => keys.has(key)));
}

export function selectNewJobs(queue, known) {
  const seen = new Set(known.flatMap(entry => jobKeys(entry.url, entry)));
  const pending = [], skipped = [];
  for (const entry of queue) {
    const keys = jobKeys(entry.url);
    if (keys.some(key => seen.has(key))) skipped.push(entry);
    else { pending.push(entry); keys.forEach(key => seen.add(key)); }
  }
  return {pending, skipped};
}

// Everything the agent has touched: the outcome ledger plus scheduled dispatches.
export async function knownJobs() {
  const state = await load('daily-state.json', {attempts:[]});
  return [...await history(), ...(state.attempts || [])];
}

export async function queueFiles(path = join(root, 'job')) {
  const output = [];
  if (!existsSync(path)) return output;
  for (const entry of (await readdir(path, {withFileTypes:true})).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = join(path, entry.name);
    if (entry.isDirectory()) output.push(...await queueFiles(file));
    else if (/\.(md|txt)$/i.test(entry.name) && entry.name.toLowerCase() !== 'readme.md') {
      const text = await readFile(file, 'utf8');
      for (const match of text.matchAll(/https?:\/\/[^\s<>()"'`]+/g)) {
        try { output.push({url:canonicalUrl(match[0].replace(/[.,;]+$/, '')), file}); } catch {}
      }
    }
  }
  return output;
}

// ---------- profile ----------
// Every fact the agent needs before it may fill applications. `/setup` asks for whatever is missing.
export const FIELDS = [
  ['identity.fullName', 'Full name as it should appear on applications'],
  ['identity.firstName', 'First name'],
  ['identity.lastName', 'Last name'],
  ['identity.email', 'Email address for applications'],
  ['identity.phone', 'Phone number with country code'],
  ['identity.linkedin', 'LinkedIn profile URL ("none" if you do not have one)'],
  ['identity.portfolio', 'GitHub / portfolio / website URL ("none" if not applicable)'],
  ['preferences.linksPolicy', 'Share GitHub/portfolio link: "always" or "required-only" (only when the form makes it mandatory)'],
  ['location.country', 'Country you live in (ISO code, e.g. IN, US, GB)'],
  ['location.city', 'City'],
  ['location.region', 'State / province / region'],
  ['location.postalCode', 'Postal / ZIP / PIN code'],
  ['location.address', 'Street address for forms that require it ("decline" to never provide it)'],
  ['citizenship', 'Citizenship(s), e.g. ["IN"]'],
  ['workAuthorization', 'For EVERY country/region you will apply in: legally authorized to work there? need visa sponsorship now or in future?'],
  ['experience.totalYears', 'Total years of professional experience'],
  ['experience.currentTitle', 'Current or most recent job title'],
  ['experience.currentEmployer', 'Current or most recent employer ("none" if not employed)'],
  ['experience.skillYears', 'Years of experience with key skills forms ask about, e.g. {"React": 6, "Python": 3}'],
  ['experience.employers', 'Every employer you have worked for (for "have you worked here before?" questions)'],
  ['education', 'Highest degree(s): degree, field, institution, graduation year'],
  ['availability.noticePeriod', 'Notice period / earliest start date'],
  ['compensation', 'Per country/currency: current pay, expected pay, absolute minimum, and whether current pay may be disclosed'],
  ['preferences.workModes', 'Acceptable work modes: remote / hybrid / onsite'],
  ['preferences.relocation', 'Willing to relocate? If yes, where'],
  ['preferences.targetRoles', 'Job titles / role types you want'],
  ['preferences.seniority', 'Seniority levels to target (e.g. Senior, Staff, Lead)'],
  ['preferences.locations', 'Where you want jobs (countries, cities, remote regions)'],
  ['preferences.excludeEmployers', 'Employers to never apply to, e.g. current employer or companies you are interviewing with ([] for none)', true],
  ['preferences.companyFilter', 'Company types to avoid (e.g. consulting, staffing agencies) or "none"'],
  ['preferences.submitMode', '"review" (agent stops before Submit for your OK) or "auto" (agent submits after verifying every answer)'],
  ['preferences.allowGoogleSignIn', 'May the agent use "Sign in with Google" when a job site offers it? (true/false)'],
  ['preferences.affirmWillingness', 'May the agent answer Yes to willingness questions (relocation/travel/on-site/time-zone) the job requires? (true/false)'],
  ['preferences.allowResumeTailoring', 'May the agent create a tailored resume copy per job (only rewording true facts)? (true/false)'],
  ['demographics.optIn', 'Store voluntary EEO/demographic answers? false = always "decline to answer" (true/false)'],
];

export const getPath = (object, path) => path.split('.').reduce((value, key) => value?.[key], object);
function setPath(object, path, value) {
  const keys = path.split('.');
  let cursor = object;
  for (const key of keys.slice(0, -1)) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('Invalid path');
    if (typeof cursor[key] !== 'object' || cursor[key] === null || Array.isArray(cursor[key])) cursor[key] = {};
    cursor = cursor[key];
  }
  cursor[keys.at(-1)] = value;
}
const isBlank = (value, allowEmpty) => value === undefined || value === null || value === '' ||
  (!allowEmpty && ((Array.isArray(value) && !value.length) || (typeof value === 'object' && !Array.isArray(value) && !Object.keys(value).length)));

export function missingFields(profile) {
  const missing = FIELDS.filter(([path, , allowEmpty]) => isBlank(getPath(profile, path), allowEmpty))
    .map(([path, question]) => ({path, question}));
  if (!profile.resumes?.length) missing.unshift({path:'resumes', question:'Resume PDF(s): give the file path of each resume you use'});
  return missing;
}

const SECRET = /password|passcode|\botp\b|one.time|cookie|token|api key|ssn|social security|passport (no|number)|national id|aadhaar|\bpan\b|bank account|credit card|cvv/i;
const DEMOGRAPHIC = /ethnic|race|gender|sexual orientation|disabilit|veteran|pronoun|transgender/i;
const slug = text => String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'resume';

// ---------- answer memory ----------
const questionKey = question => question.trim().toLowerCase().replace(/\s+/g, ' ');
const SCOPE = /^(global|(?:country|employer|job):.+)$/;
export async function remember(question, value, scope) {
  if (!SCOPE.test(scope)) throw new Error('Scope must be global, country:<ISO>, employer:<company domain>, or job:<URL>');
  if (SECRET.test(question)) throw new Error('Refusing to store secrets, passwords or ID numbers');
  if (DEMOGRAPHIC.test(question) && (await load('profile.json', {})).demographics?.optIn !== true) {
    throw new Error('Demographic answers need demographics.optIn=true in the profile (set by the user in /setup)');
  }
  const memory = await load('answers.json', {answers:[]});
  const answer = {question:question.trim(), key:questionKey(question), scope:scope.startsWith('job:') ? `job:${canonicalUrl(scope.slice(4))}` : scope, value, source:'user', checkedAt:now()};
  const index = memory.answers.findIndex(a => a.key === answer.key && a.scope === answer.scope);
  if (index < 0) memory.answers.push(answer); else memory.answers[index] = answer;
  await save('answers.json', memory);
  return answer;
}
// Narrowest scope wins: job > employer > country > global. Answers never leak across different scopes.
export async function lookup(question, scopes = []) {
  const {answers} = await load('answers.json', {answers:[]});
  const key = questionKey(question);
  for (const scope of [...scopes, 'global']) {
    const found = answers.find(a => a.key === key && a.scope === scope);
    if (found) return found;
  }
  return null;
}

// ---------- outcomes ----------
export const STATUSES = ['prepared', 'submitted', 'blocked', 'skipped', 'closed', 'submission_unknown', 'user_completed'];
// Never applied to again. Daily-run dispatches without a status are also never replayed automatically.
export const FINAL = ['submitted', 'submission_unknown', 'user_completed'];
export async function record(input) {
  const entry = {...input, url:canonicalUrl(input.url)};
  if (!STATUSES.includes(entry.status)) throw new Error(`status must be one of ${STATUSES.join(', ')}`);
  if (!entry.employer || !entry.role || !entry.evidence) throw new Error('record needs employer, role and evidence (observed text/reference or blocker)');
  if (['prepared', 'submitted'].includes(entry.status) && !entry.resume) throw new Error('prepared/submitted records need the exact resume path');
  entry.timestamp = now();
  await privateDir();
  const path = join(dataDir(), 'applications.jsonl');
  await appendFile(path, JSON.stringify(entry) + '\n', {mode:0o600});
  if (process.platform !== 'win32') await chmod(path, 0o600);
  return entry;
}

// ---------- resumes ----------
async function addResume(file, {label, focus, tailoredFor}) {
  const source = resolve(process.cwd(), file);
  if (!/\.pdf$/i.test(source) || !(await stat(source)).isFile()) throw new Error('Resume must be an existing .pdf file');
  if (!label) throw new Error('--label is required');
  const dir = join(dataDir(), 'resumes');
  await privateDir(dir);
  let target = source;
  if (relative(dir, source).startsWith('..') || isAbsolute(relative(dir, source))) {
    target = join(dir, `${slug(label)}.pdf`);
    if (existsSync(target)) throw new Error(`A resume labelled "${label}" already exists: ${target}`);
    await copyFile(source, target);
  }
  if (process.platform !== 'win32') await chmod(target, 0o600);
  const profile = await load('profile.json', {});
  profile.resumes ||= [];
  if (profile.resumes.some(r => r.label === label)) throw new Error(`Label "${label}" is already used`);
  const entry = {label, path:target, focus:focus || '', addedAt:now(), ...(tailoredFor ? {tailoredFor:canonicalUrl(tailoredFor)} : {})};
  profile.resumes.push(entry);
  await save('profile.json', profile);
  return entry;
}

// ---------- doctor / schedule ----------
function which(binary) {
  try { return execFileSync(process.platform === 'win32' ? 'where' : 'which', [binary], {encoding:'utf8'}).split(/\r?\n/)[0].trim() || null; }
  catch { return null; }
}
async function doctor() {
  const profile = await load('profile.json', {});
  const major = Number(process.versions.node.split('.')[0]);
  const checks = {
    node: {ok:major >= 18, detail:process.versions.node},
    claude: {ok:Boolean(which('claude')), detail:which('claude') || 'Install: npm install -g @anthropic-ai/claude-code'},
    npx: {ok:Boolean(which('npx')), detail:which('npx') || 'Comes with Node.js; needed for the Playwright browser'},
    chrome: {ok:Boolean(findChrome()), detail:findChrome() || 'Install Google Chrome (or set CHROME_PATH)'},
  };
  const missing = missingFields(profile);
  return {ok:Object.values(checks).every(c => c.ok), checks, setupComplete:!missing.length, missingFacts:missing.length, dataDir:dataDir()};
}

const LABEL = 'com.job-apply-agent.daily';
function scheduleSpec(time) {
  const [hour, minute] = time.split(':').map(Number);
  if (!(hour >= 0 && hour < 24 && minute >= 0 && minute < 60)) throw new Error('--time must be HH:MM (24h)');
  const claude = which('claude');
  if (!claude) throw new Error('claude CLI not found in PATH');
  const path = [...new Set([dirname(process.execPath), dirname(claude), '/usr/local/bin', '/opt/homebrew/bin', '/usr/bin', '/bin'])].join(':');
  return {hour, minute, path, node:process.execPath, script:join(root, 'scripts', 'daily.mjs'), log:join(dataDir(), 'scheduler.log')};
}
const xml = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
async function schedule(action, time = '10:00') {
  const platform = process.platform;
  if (platform === 'darwin') {
    const plist = join(process.env.HOME, 'Library', 'LaunchAgents', `${LABEL}.plist`);
    const domain = `gui/${process.getuid()}`;
    if (action === 'status') return {installed:existsSync(plist), plist};
    if (action === 'remove') {
      try { execFileSync('launchctl', ['bootout', domain, plist], {stdio:'ignore'}); } catch {}
      if (existsSync(plist)) await (await import('node:fs/promises')).rm(plist);
      return {removed:true};
    }
    const s = scheduleSpec(time);
    await privateDir();
    const body = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${xml(s.node)}</string><string>${xml(s.script)}</string></array>
  <key>WorkingDirectory</key><string>${xml(root)}</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml(s.path)}</string></dict>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>${s.hour}</integer><key>Minute</key><integer>${s.minute}</integer></dict>
  <key>StandardOutPath</key><string>${xml(s.log)}</string>
  <key>StandardErrorPath</key><string>${xml(s.log)}</string>
</dict></plist>
`;
    await mkdir(dirname(plist), {recursive:true});
    try { execFileSync('launchctl', ['bootout', domain, plist], {stdio:'ignore'}); } catch {}
    await writeFile(plist, body);
    execFileSync('launchctl', ['bootstrap', domain, plist]);
    return {installed:true, plist, time};
  }
  if (platform === 'linux') {
    const marker = `# ${LABEL} ${root}`;
    let current = '';
    try { current = execFileSync('crontab', ['-l'], {encoding:'utf8'}); } catch {}
    const kept = current.split('\n').filter(line => line && !line.endsWith(marker));
    if (action === 'status') return {installed:current.includes(marker)};
    if (action === 'install') {
      const s = scheduleSpec(time);
      const q = value => `'${String(value).replace(/'/g, `'\\''`)}'`;
      kept.push(`${s.minute} ${s.hour} * * * cd ${q(root)} && PATH=${q(s.path)} ${q(s.node)} ${q(s.script)} >> ${q(s.log)} 2>&1 ${marker}`);
    }
    execFileSync('crontab', ['-'], {input:kept.join('\n') + '\n'});
    return action === 'install' ? {installed:true, time} : {removed:true};
  }
  if (platform === 'win32') {
    const name = 'JobApplyAgentDaily';
    if (action === 'status') { try { execFileSync('schtasks', ['/Query', '/TN', name], {stdio:'ignore'}); return {installed:true}; } catch { return {installed:false}; } }
    if (action === 'remove') { execFileSync('schtasks', ['/Delete', '/TN', name, '/F']); return {removed:true}; }
    const s = scheduleSpec(time);
    execFileSync('schtasks', ['/Create', '/F', '/SC', 'DAILY', '/TN', name, '/ST', time, '/TR', `"${s.node}" "${s.script}"`]);
    return {installed:true, time};
  }
  throw new Error(`Scheduling is not supported on ${platform}`);
}

// ---------- CLI ----------
const flag = (args, name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const parseValue = raw => { try { return JSON.parse(raw); } catch { return raw; } };
const USAGE = `Usage: node scripts/jobctl.mjs <command>
  doctor                                   check prerequisites and setup status
  profile                                  print profile + saved answers
  missing                                  list facts still needed before applying
  set <dot.path> <JSON or text>            save a user-confirmed profile fact
  add-resume <file.pdf> --label <name> [--focus <text>] [--tailored-for <job URL>]
  resumes                                  list registered resumes
  remember <question> <JSON or text> <scope>   scope: global | country:<ISO> | employer:<domain> | job:<URL>
  lookup <question> [scope ...]            narrowest scope first, global fallback
  check <url> [--employer <name>] [--req <requisition id>]   duplicate check
  record <JSON>                            append an observed outcome
  history                                  print all outcomes
  queue                                    new URLs in job/ not yet handled
  schedule install|remove|status [--time HH:MM]`;

export async function main(argv) {
  const args = [...argv];
  const command = args.shift();
  switch (command) {
    case 'doctor': return print(await doctor());
    case 'profile': return print({profile:await load('profile.json', {}), answers:(await load('answers.json', {answers:[]})).answers});
    case 'missing': { const missing = missingFields(await load('profile.json', {})); return print({complete:!missing.length, missing}); }
    case 'set': {
      const [path, raw] = args;
      if (!path || raw === undefined || args.length !== 2) throw new Error('set <dot.path> <value>');
      if (path === 'resumes' || path.startsWith('resumes.')) throw new Error('Use add-resume for resumes');
      if (SECRET.test(path)) throw new Error('Refusing to store secrets or ID numbers');
      const profile = await load('profile.json', {});
      setPath(profile, path, parseValue(raw));
      profile.updatedAt = now();
      await save('profile.json', profile);
      return print({saved:path, value:getPath(profile, path)});
    }
    case 'add-resume': {
      const label = flag(args, '--label'), focus = flag(args, '--focus'), tailoredFor = flag(args, '--tailored-for');
      if (args.length !== 1) throw new Error('add-resume <file.pdf> --label <name> [--focus <text>] [--tailored-for <URL>]');
      return print(await addResume(args[0], {label, focus, tailoredFor}));
    }
    case 'resumes': return print((await load('profile.json', {})).resumes || []);
    case 'remember': {
      if (args.length !== 3) throw new Error('remember <question> <value> <scope>');
      return print(await remember(args[0], parseValue(args[1]), args[2]));
    }
    case 'lookup': {
      if (!args.length) throw new Error('lookup <question> [scope ...]');
      return print(await lookup(args[0], args.slice(1).map(s => s.startsWith('job:') ? `job:${canonicalUrl(s.slice(4))}` : s)));
    }
    case 'check': {
      const employer = flag(args, '--employer'), requisitionId = flag(args, '--req');
      if (args.length !== 1) throw new Error('check <url> [--employer <name>] [--req <id>]');
      const previous = findDuplicates({url:args[0], employer, requisitionId}, await knownJobs());
      const applied = previous.some(entry => FINAL.includes(entry.status));
      return print({url:canonicalUrl(args[0]), applied, seenBefore:previous.length > 0, previous});
    }
    case 'record': {
      if (args.length !== 1) throw new Error('record <JSON object>');
      const entry = await record(JSON.parse(args[0]));
      return print({recorded:true, url:entry.url, status:entry.status});
    }
    case 'history': return print(await history());
    case 'queue': return print(selectNewJobs(await queueFiles(), await knownJobs()));
    case 'schedule': {
      const time = flag(args, '--time');
      if (!['install', 'remove', 'status'].includes(args[0])) throw new Error('schedule install|remove|status [--time HH:MM]');
      return print(await schedule(args[0], time));
    }
    default:
      console.log(USAGE);
      if (command && !['help', '--help', '-h'].includes(command)) process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main(process.argv.slice(2)).catch(error => { console.error(`Error: ${error.message}`); process.exitCode = 1; });
}
