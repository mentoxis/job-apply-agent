import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = await mkdtemp(join(tmpdir(), 'job-agent-test-'));
process.env.JOB_AGENT_DATA = dir;
const ctl = await import('../scripts/jobctl.mjs');
after(() => rm(dir, {recursive:true, force:true}));

test('the same job reached through different URLs is one job', () => {
  const linkedin = [
    'https://www.linkedin.com/jobs/view/4012345678/?trk=public_jobs&refId=abc',
    'https://linkedin.com/jobs/view/senior-engineer-at-acme-4012345678',
    'https://www.linkedin.com/jobs/search/?currentJobId=4012345678&keywords=react',
  ];
  for (const url of linkedin.slice(1)) assert.equal(ctl.findDuplicates({url}, [{url:linkedin[0]}]).length, 1, url);

  const greenhouse = {url:'https://job-boards.greenhouse.io/acme/jobs/7001234?utm_source=x'};
  assert.equal(ctl.findDuplicates({url:'https://boards.greenhouse.io/acme/jobs/7001234/apply'}, [greenhouse]).length, 1);

  const id = '3f2b8c1e-9d4a-4b7e-8c2f-1a2b3c4d5e6f';
  assert.equal(ctl.findDuplicates({url:`https://jobs.ashbyhq.com/acme/${id}/application`}, [{url:`https://acme.com/careers?ashby_jid=x&id=1#${id}`, requisitionId:id}]).length, 1);
});

test('numeric IDs stay scoped to their site and requisitions to their employer', () => {
  const known = [{url:'https://jobs.lever.co/acme/123456', employer:'Acme Inc.', requisitionId:'R-77'}];
  assert.equal(ctl.findDuplicates({url:'https://jobs.lever.co/other/123456'}, known).length, 0);
  assert.equal(ctl.findDuplicates({url:'https://careers.acme.com/job/xyz', employer:'ACME', requisitionId:'r-77'}, known).length, 1);
  assert.equal(ctl.findDuplicates({url:'https://careers.globex.com/job/xyz', employer:'Globex', requisitionId:'R-77'}, known).length, 0);
});

test('queue selection drops known jobs and in-batch repeats', () => {
  const {pending, skipped} = ctl.selectNewJobs(
    [{url:'https://a.example/jobs/100001'}, {url:'https://a.example/jobs/100001?utm_source=mail'}, {url:'https://b.example/jobs/200002'}],
    [{url:'https://b.example/jobs/200002/apply'}]);
  assert.deepEqual(pending.map(j => j.url), ['https://a.example/jobs/100001']);
  assert.equal(skipped.length, 2);
});

test('setup reports missing facts until each is answered', () => {
  const all = ctl.missingFields({});
  assert.equal(all[0].path, 'resumes');
  assert.ok(all.some(m => m.path === 'workAuthorization'));
  const profile = {resumes:[{label:'main'}]};
  for (const [path] of ctl.FIELDS) {
    let cursor = profile; const keys = path.split('.');
    for (const key of keys.slice(0, -1)) cursor = cursor[key] ||= {};
    cursor[keys.at(-1)] = path === 'preferences.excludeEmployers' ? [] : 'x';
  }
  assert.deepEqual(ctl.missingFields(profile), []);
  profile.workAuthorization = {};
  assert.deepEqual(ctl.missingFields(profile).map(m => m.path), ['workAuthorization']);
});

test('answers resolve narrowest scope first and never cross scopes', async () => {
  await ctl.remember('Do you require visa sponsorship?', 'No', 'country:IN');
  await ctl.remember('Do you require visa sponsorship?', 'Yes', 'country:GB');
  await ctl.remember('Expected salary', '30 LPA', 'global');
  await ctl.remember('Expected salary', '45 LPA', 'job:https://acme.com/jobs/1?utm_source=li');
  assert.equal((await ctl.lookup('do you  require visa sponsorship?', ['country:GB'])).value, 'Yes');
  assert.equal(await ctl.lookup('Do you require visa sponsorship?', ['country:US']), null);
  assert.equal((await ctl.lookup('Expected salary', ['job:https://acme.com/jobs/1'])).value, '45 LPA');
  assert.equal((await ctl.lookup('Expected salary', ['job:https://acme.com/jobs/2'])).value, '30 LPA');
});

test('secrets are refused and demographics need opt-in', async () => {
  await assert.rejects(ctl.remember('Account password', 'hunter2', 'global'), /secrets/);
  await assert.rejects(ctl.remember('Passport number', 'X1', 'global'), /secrets/);
  await assert.rejects(ctl.remember('Gender', 'Female', 'global'), /optIn/);
  await ctl.save('profile.json', {demographics:{optIn:true}});
  assert.equal((await ctl.remember('Gender', 'Female', 'global')).value, 'Female');
});

test('outcomes need evidence and the resume used', async () => {
  const base = {url:'https://acme.com/jobs/9', employer:'Acme', role:'Engineer'};
  await assert.rejects(ctl.record({...base, status:'submitted', evidence:'Thanks for applying'}), /resume/);
  await assert.rejects(ctl.record({...base, status:'submitted', resume:'/r.pdf'}), /evidence/);
  await assert.rejects(ctl.record({...base, status:'done', resume:'/r.pdf', evidence:'x'}), /status/);
  await ctl.record({...base, status:'submitted', resume:'/r.pdf', evidence:'Thanks for applying'});
  const known = await ctl.knownJobs();
  assert.ok(ctl.findDuplicates({url:'https://acme.com/jobs/9?utm_campaign=x'}, known).some(e => ctl.FINAL.includes(e.status)));
});
