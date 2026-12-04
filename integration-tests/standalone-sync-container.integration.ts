import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const id = `cmv-sync-test-${Date.now()}-${process.pid}`;
const network = id;
const db = `${id}-db`;
const web = `${id}-web`;
const authWeb = `${id}-auth-web`;
const syncImage = `${id}-sync`;
const webImage = `${id}-web-image`;
const databaseUrl = `postgresql://metrics:integration-only@${db}:5432/metrics`;
const sessionPassword = 'integration-only-session-password-123456789';

async function docker(...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('docker', args, {
    timeout: 900_000,
    maxBuffer: 10 * 1024 * 1024,
  });
  return stdout.trim();
}

async function waitFor(label: string, probe: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      if (await probe()) return;
    } catch {
      // The container may still be starting.
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw new Error(`${label} did not become ready`);
}

interface ResponseData {
  status: number;
  body: string;
}

async function request(container: string, path: string, method = 'GET', authorization?: string): Promise<ResponseData> {
  const response = await docker('exec', container, 'node', '-e', `
    fetch(process.argv[1], {
      method: process.argv[2],
      headers: process.argv[3] ? { authorization: process.argv[3] } : {},
    }).then(async response => {
      console.log(JSON.stringify({ status: response.status, body: await response.text() }));
    }).catch(error => { console.error(error); process.exitCode = 1; });
  `, `http://127.0.0.1${path}`, method, authorization || '');
  return JSON.parse(response) as ResponseData;
}

describe('standalone sync container', () => {
  beforeAll(async () => {
    await docker('build', '--quiet', '-f', 'Dockerfile.sync', '-t', syncImage, '.');
    await docker('build', '--quiet', '-t', webImage, '.');
    await docker('network', 'create', '--internal', network);
    await docker(
      'run', '-d', '--name', db, '--network', network,
      '-e', 'POSTGRES_USER=metrics', '-e', 'POSTGRES_PASSWORD=integration-only',
      '-e', 'POSTGRES_DB=metrics', 'postgres:16-alpine',
    );
    await waitFor('PostgreSQL', async () => {
      await docker('exec', db, 'pg_isready', '-U', 'metrics', '-d', 'metrics');
      return true;
    });
  });

  afterAll(async () => {
    await docker('rm', '-f', db, web, authWeb).catch(() => undefined);
    await docker('network', 'rm', network).catch(() => undefined);
    await docker('image', 'rm', syncImage, webImage).catch(() => undefined);
  });

  it('writes metrics without the web app and enforces the admin session boundary', async () => {
    await docker(
      'run', '--rm', '--network', network,
      '-e', `DATABASE_URL=${databaseUrl}`,
      '-e', 'NUXT_PUBLIC_SCOPE=organization', '-e', 'NUXT_PUBLIC_GITHUB_ORG=sync-test-org',
      '-e', 'NUXT_PUBLIC_IS_DATA_MOCKED=true', '-e', 'NUXT_PUBLIC_REQUIRE_AUTH=true',
      '-e', 'NUXT_GITHUB_TOKEN=integration-only', '-e', 'SYNC_DAYS_BACK=1',
      syncImage,
    );

    const day = await docker(
      'exec', db, 'psql', '-U', 'metrics', '-d', 'metrics', '-Atc',
      "SELECT metrics_date FROM metrics WHERE scope = 'organization' AND identifier = 'sync-test-org' AND report_data IS NOT NULL",
    );
    expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    for (const [container, requireAuth] of [[web, false], [authWeb, true]] as const) {
      await docker(
        'run', '-d', '--name', container, '--network', network,
        '-e', `DATABASE_URL=${databaseUrl}`,
        '-e', 'NUXT_PUBLIC_SCOPE=organization', '-e', 'NUXT_PUBLIC_GITHUB_ORG=sync-test-org',
        '-e', 'NUXT_PUBLIC_IS_DATA_MOCKED=false', '-e', `NUXT_PUBLIC_REQUIRE_AUTH=${requireAuth}`,
        '-e', `NUXT_SESSION_PASSWORD=${sessionPassword}`, webImage,
      );
      await waitFor(container, async () => (await request(container, '/api/health')).status === 200);
    }

    const params = new URLSearchParams({
      scope: 'organization', githubOrg: 'sync-test-org', since: day, until: day,
    });
    const metrics = await request(web, `/api/metrics?${params}`);
    expect(metrics.status).toBe(200);
    const data = JSON.parse(metrics.body) as { reportData: { day: string }[]; usage: unknown[] };
    expect(data.reportData).toHaveLength(1);
    expect(data.reportData[0]?.day).toBe(day);
    expect(data.usage).toHaveLength(1);

    for (const [path, method] of [['overview', 'GET'], ['sync', 'POST']] as const) {
      const response = await request(authWeb, `/api/admin/${path}`, method, 'Bearer integration-only');
      expect(response.status, path).toBe(401);
    }
  });
});
