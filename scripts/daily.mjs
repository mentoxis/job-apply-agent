#!/usr/bin/env node
// Unattended daily run: applies to new URLs in job/ and runs any saved daily portal searches.
// Every job is marked dispatched BEFORE the agent starts, so a crash never causes a second submission.
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { root, load, save, queueFiles, knownJobs, selectNewJobs, missingFields } from './jobctl.mjs';

const data = process.env.JOB_AGENT_DATA || join(root, 'data');
const lockPath = join(data, '.daily-lock');
const HOUR = 60 * 60 * 1000;
const log = value => console.log(JSON.stringify({time:new Date().toISOString(), ...value}));
export const localDate = (date = new Date()) => date.toLocaleDateString('en-CA');

async function acquireLock() {
  await mkdir(data, {recursive:true, mode:0o700});
  try { await mkdir(lockPath, {mode:0o700}); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    let owner;
    try { owner = JSON.parse(await readFile(join(lockPath, 'owner.json'), 'utf8')); }
    catch { log({event:'already-running', detail:'lock exists; inspect data/.daily-lock'}); return false; }
    try { process.kill(owner.pid, 0); log({event:'already-running', pid:owner.pid}); return false; }
    catch (error) {
      if (error.code !== 'ESRCH') throw error;
      await rm(lockPath, {recursive:true});
      return acquireLock();
    }
  }
  await writeFile(join(lockPath, 'owner.json'), JSON.stringify({pid:process.pid}), {mode:0o600});
  return true;
}

function runClaude(prompt) {
  return new Promise(resolve => {
    const windows = process.platform === 'win32'; // claude is a .cmd shim on Windows, which needs a shell
    const child = spawn('claude', ['-p', windows ? `"${prompt.replace(/"/g, '')}"` : prompt], {cwd:root, stdio:['ignore', 'inherit', 'inherit'], shell:windows});
    const timer = setTimeout(() => child.kill('SIGTERM'), HOUR);
    child.on('error', error => { clearTimeout(timer); log({event:'spawn-error', message:error.message}); resolve(1); });
    child.on('exit', code => { clearTimeout(timer); resolve(code ?? 1); });
  });
}

async function main(args) {
  const dryRun = args.includes('--dry-run');
  if (args.some(arg => arg !== '--dry-run')) throw new Error('Usage: node scripts/daily.mjs [--dry-run]');
  const profile = await load('profile.json', {});
  const missing = missingFields(profile);
  if (missing.length) { log({event:'setup-incomplete', missing:missing.map(m => m.path), detail:'Run /setup in Claude Code first'}); process.exitCode = 1; return; }
  const platforms = profile.preferences?.dailyDiscovery?.platforms || [];
  const state = await load('daily-state.json', {attempts:[], discoveryRuns:[]});
  const today = localDate();
  const discoveryDue = platforms.length > 0 && !(state.discoveryRuns || []).some(run => run.date === today);
  if (dryRun) { log({event:'preview', ...selectNewJobs(await queueFiles(), await knownJobs()), discoveryDue, platforms}); return; }
  if (!await acquireLock()) return;
  try {
    const {pending, skipped} = selectNewJobs(await queueFiles(), await knownJobs());
    log({event:'queue', newJobs:pending.length, skipped:skipped.length});
    for (const job of pending) {
      // Re-check right before dispatch: the user may have applied manually meanwhile.
      if (!selectNewJobs([job], await knownJobs()).pending.length) continue;
      const current = await load('daily-state.json', {attempts:[], discoveryRuns:[]});
      const attempt = {url:job.url, file:job.file, startedAt:new Date().toISOString()};
      current.attempts.push(attempt);
      await save('daily-state.json', current);
      log({event:'dispatch', url:job.url});
      attempt.exitCode = await runClaude(`/apply --unattended ${job.url}`);
      attempt.finishedAt = new Date().toISOString();
      await save('daily-state.json', current);
      log({event:'agent-exited', url:job.url, exitCode:attempt.exitCode, detail:'Outcome is in data/applications.jsonl; exit code is not proof of submission'});
      if (attempt.exitCode !== 0) { process.exitCode = attempt.exitCode; break; }
    }
    if (discoveryDue && !process.exitCode) {
      const current = await load('daily-state.json', {attempts:[], discoveryRuns:[]});
      const run = {date:today, platforms, startedAt:new Date().toISOString()};
      (current.discoveryRuns ||= []).push(run);
      await save('daily-state.json', current); // marked before dispatch: a failed run is not replayed today
      for (const platform of platforms) {
        log({event:'dispatch-discovery', platform});
        const code = await runClaude(`/find-jobs --unattended ${platform}`);
        (run.exitCodes ||= {})[platform] = code;
        await save('daily-state.json', current);
        if (code !== 0) process.exitCode = code;
      }
    }
    log({event:'complete'});
  } finally { await rm(lockPath, {recursive:true, force:true}); }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main(process.argv.slice(2)).catch(error => { log({event:'error', message:error.message}); process.exitCode = 1; });
}
