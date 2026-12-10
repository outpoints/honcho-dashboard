// Synthetic browser checks for Honcho 3.8 support: list totals read through
// each page's `total_kind` (an estimate, a lower bound below the count limit),
// and no control or request for the experimental features (auto workspaces and
// ingest, the conclusion graph, the experimental feature list), which Plastic
// Labs asks clients to leave alone until they are stable. Runs a 3.8.0 server,
// a build from main that reports 3.7.0 with `total_kind`, a 3.7.0 server, and a
// server with an unparseable version that sends `total_kind` anyway. Every data
// request is intercepted; nothing can reach a real Honcho server or another origin.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const base = process.env.DASHBOARD_TEST_URL ?? 'http://127.0.0.1:3108';
const output = process.env.DASHBOARD_TEST_OUTPUT ?? `${process.env.TMPDIR ?? '.'}/honcho38-dashboard-review`;
const captures = process.env.DASHBOARD_TEST_CAPTURES !== '0';
await mkdir(output, { recursive: true });

const date = '2026-12-03T16:00:00Z';
const WS = 'synthetic-workspace';
const AUTO_WS = 'synthetic-imports';
const W = `/v3/workspaces/${WS}`;

// /openapi.json evidence, as published at each tag.
const SCHEMA_370 = {
  Page_Conclusion_: { properties: { items: {}, total: { type: 'integer', description: "Number of matching rows, exact up to the server's PAGINATION_COUNT_LIMIT (default 100000)." } } },
  Workspace: { properties: { id: {}, auto: {} } },
  WorkspaceCreate: { properties: { name: {}, auto: {} } },
  IngestStatus: { properties: { records: {} } },
};
const SCHEMA_380 = {
  ...SCHEMA_370,
  Page_Conclusion_: { properties: { ...SCHEMA_370.Page_Conclusion_.properties, total_kind: { type: 'string', enum: ['exact', 'estimate', 'at_least', 'at_most'] }, next_cursor: {} } },
  ExperimentalFeature: { properties: { name: {}, description: {}, enabled: {} } },
};
const SERVERS = {
  '3.8.0': { version: '3.8.0', schemas: SCHEMA_380, sendsKind: true, readsKind: true },
  // Built from main after 3.7.0: reports 3.7.0 but publishes total_kind.
  main: { version: '3.7.0', schemas: SCHEMA_380, sendsKind: true, readsKind: true },
  '3.7.0': { version: '3.7.0', schemas: SCHEMA_370, sendsKind: false, readsKind: false },
  // Unverified: a kind in the response is not trusted.
  unknown: { version: 'development', schemas: {}, sendsKind: true, readsKind: false, notice: /Server version is unverified/ },
};

// What schemaProbes reports for a database between 3.7.0 and 3.8.0 (schema-health tests pin the text).
const MAIN_SCHEMA = "34f66b471abf · between the Honcho 3.7.0 and 3.8.0 schemas (a build from Honcho's main branch)";

// Totals, with the kind a 3.8 server sends for each list.
const PEERS_TOTAL = { total: 950_040, total_kind: 'estimate' };
const SESSIONS_TOTAL = { total: 100_001, total_kind: 'at_least' };
const CONCLUSION_COUNT = { total: 1_234, total_kind: 'exact' };
// A stale cached count raised just past the page while a next page exists.
const CONCLUSION_LIST = { total: 151, total_kind: 'at_least' };

const pageOf = (items, { total, total_kind }, server, size = 50) => ({
  items, total, page: 1, size, pages: Math.max(1, Math.ceil(total / size)),
  ...(server.sendsKind ? { total_kind, next_cursor: items.length ? 'synthetic-cursor' : null } : {}),
});

function fixture() {
  const workspaces = [
    { id: WS, metadata: {}, configuration: {}, created_at: date, auto: false },
    { id: AUTO_WS, metadata: {}, configuration: {}, created_at: date, auto: true },
  ];
  const peers = [
    { id: 'alice', workspace_id: WS, metadata: {}, configuration: { observe_me: true }, created_at: date },
    { id: 'assistant', workspace_id: WS, metadata: {}, configuration: { observe_me: false }, created_at: date },
  ];
  const sessions = [{ id: 'session-1', workspace_id: WS, metadata: {}, configuration: {}, is_active: true, created_at: date }];
  const conclusions = [
    { id: 'c1', content: 'Alice drinks tea every morning.', observer_id: 'alice', observed_id: 'alice', session_id: 'session-1', level: 'explicit', source_ids: [], times_derived: 1, created_at: date },
  ];
  return { workspaces, peers, sessions, conclusions };
}

const browser = await chromium.launch({ headless: true });
const unexpected = [];
const errors = [];
const overflows = [];

async function contextFor(key, viewport) {
  const server = SERVERS[key];
  const data = fixture();
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  await context.addInitScript(({ ws }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('honcho-dashboard:instances', JSON.stringify([{ id: 'synthetic', name: 'Synthetic fixture', baseUrl: 'http://synthetic.invalid:8000' }]));
    localStorage.setItem('honcho-dashboard:activeId', 'synthetic');
    localStorage.setItem('honcho-dashboard:activeWorkspaceId', ws);
    localStorage.setItem('honcho-dashboard:theme', 'dark');
    localStorage.setItem('honcho-dashboard:writeActions', 'true');
  }, { ws: WS });
  const calls = [];
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== new URL(base).origin) { unexpected.push(url.href); return route.abort(); }
    const path = url.pathname.replace(/^\/api\/honcho/, '');
    const isData = path.startsWith('/v3/') || url.pathname.startsWith('/api/') || ['/health', '/openapi.json', '/deriver/metrics'].includes(path);
    if (!isData) return route.continue();
    let body; try { body = req.postDataJSON(); } catch {}
    const method = req.method();
    const size = Number(url.searchParams.get('size') ?? body?.size ?? 50);
    calls.push({ method, path, query: url.search, body });
    const reply = (json, status = 200) => route.fulfill({ json, status });
    if (path === '/openapi.json') return reply({ info: { version: server.version }, components: { schemas: server.schemas } });
    if (path === '/health') return reply({ status: 'ok' });
    if (path === '/deriver/metrics') return reply({ detail: 'No measurement' }, 404);
    if (path === '/v3/workspaces/list') return reply(pageOf(data.workspaces, { total: 2, total_kind: 'exact' }, server));
    if (path === '/v3/workspaces' && method === 'POST') {
      const known = data.workspaces.find((w) => w.id === body?.id);
      if (known) return reply(known);
      if (body?.id === 'synthetic-new') return reply({ id: body.id, metadata: {}, configuration: {}, created_at: date, auto: false });
      unexpected.push(`${key}: get-or-create of unknown workspace ${body?.id}`);
      return reply({ detail: 'unknown' }, 404);
    }
    if (path === `${W}/peers/list`) {
      // Overview counts peers with a one-row read; pages that list every peer walk to the real end.
      if (size === 1) return reply(pageOf(data.peers, PEERS_TOTAL, server, size));
      return reply({ ...pageOf(data.peers, { total: data.peers.length, total_kind: 'exact' }, server, size), ...(server.sendsKind ? { next_cursor: null } : {}) });
    }
    if (path === `${W}/peers` && method === 'POST') return reply(data.peers.find((p) => p.id === body?.id) ?? {});
    if (/\/peers\/[\w-]+\/sessions$/.test(path)) return reply(pageOf(data.sessions, SESSIONS_TOTAL, server, size));
    if (/\/peers\/[\w-]+\/card$/.test(path)) return reply({ peer_card: ['IDENTITY: Name: Alice'] });
    if (path === `${W}/sessions/list`) return reply(pageOf(data.sessions, SESSIONS_TOTAL, server, size));
    if (path === `${W}/conclusions/list`) {
      return reply(size === 1 ? pageOf(data.conclusions, CONCLUSION_COUNT, server, 1) : pageOf(data.conclusions, CONCLUSION_LIST, server, size));
    }
    if (path === `${W}/scopes/list`) return reply(pageOf([], { total: 0, total_kind: 'exact' }, server));
    if (path === `${W}/queue/status`) return reply({ total_work_units: 4, completed_work_units: 4, in_progress_work_units: 0, pending_work_units: 0 });
    if (path === `${W}/dreams/list` && method === 'POST') return reply({ ...pageOf([], { total: 0, total_kind: 'exact' }, server), size: 20 });
    if (path === '/api/operator/diagnostics') return reply({ generated_at: date, probes: [{ id: 'db.schema_revision', category: 'database', label: 'schema revision', status: 'ok', message: MAIN_SCHEMA }] });
    if (path.startsWith('/api/operator/')) return reply({ available: false, reason: 'Synthetic test has no operator DB' });
    unexpected.push(`${key}: ${method} ${path}${url.search}`);
    return reply({ detail: 'Not in fixture' }, 404);
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${key}: ${e.message}`));
  return { context, page, calls };
}

const dialog = (page) => page.getByRole('dialog');
const main = (page) => page.locator('main');
async function noOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (overflow > 1) overflows.push(`${label}: ${overflow}px`);
}
async function shot(page, name) {
  if (!captures) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${output}/${name}.png`, fullPage: true });
}
const EXPERIMENTAL = /\/(ingest|graph)\b|\/v3\/experimental\b/;

try {
  for (const key of Object.keys(SERVERS)) {
    const server = SERVERS[key];
    const { context, page, calls } = await contextFor(key, { width: 1440, height: 1000 });

    // --- OVERVIEW: tiles read each list's kind -----------------------------------
    await page.goto(`${base}/#/overview`);
    if (server.notice) await page.getByText(server.notice).first().waitFor();
    const nav = page.getByRole('navigation');
    await nav.getByRole('button', { name: 'OVERVIEW' }).waitFor();
    assert.equal(await nav.getByRole('button', { name: 'IMPORTS' }).count(), 0, `${key}: no IMPORTS page`);
    await main(page).getByText(server.readsKind ? '≈950,000' : '100,000+', { exact: true }).first().waitFor();
    await main(page).getByText('1,234', { exact: true }).first().waitFor();
    if (server.readsKind) assert.equal(await main(page).getByText('950,040', { exact: true }).count(), 0, `${key}: an estimate never reads as a count`);
    await shot(page, `${key}-overview`);

    // --- CONCLUSIONS: a lower bound below the limit, and the page count ------------
    await page.goto(`${base}/#/conclusions`);
    await page.getByText('Alice drinks tea every morning.').first().waitFor();
    await page.getByText(server.readsKind ? '151+ total' : '151 total', { exact: true }).waitFor();
    await main(page).getByText(server.readsKind ? /page 1 \/ 7\+/ : /page 1 \/ 7$/).first().waitFor();
    await shot(page, `${key}-conclusions`);

    // --- PEERS: the session count on a peer row ------------------------------------
    await page.goto(`${base}/#/peers`);
    await main(page).locator('button[aria-controls]').filter({ hasText: 'alice' }).first().click();
    await main(page).getByRole('button', { name: /^SESSIONS/ }).getByText('100,000+').waitFor();

    // --- DIAGNOSTICS: a long probe message wraps instead of being cut off ------------
    if (key === 'main') {
      await page.goto(`${base}/#/diagnostics`);
      const message = main(page).getByText(MAIN_SCHEMA, { exact: true });
      await message.waitFor();
      assert.ok(await message.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${key}: schema message is cut off`);
    }

    // --- WORKSPACES: an auto workspace reads like any other, and none is created ----
    await page.goto(`${base}/#/workspaces`);
    await page.getByText(`[ ${AUTO_WS.toUpperCase()} ]`, { exact: true }).waitFor();
    assert.equal(await main(page).getByText('auto', { exact: true }).count(), 0, `${key}: no auto chip`);
    await main(page).getByRole('button', { name: 'NEW_WORKSPACE', exact: true }).click();
    assert.equal(await dialog(page).getByRole('checkbox').count(), 0, `${key}: no AUTO option`);
    await dialog(page).getByRole('textbox').fill('synthetic-new');
    await dialog(page).getByRole('button', { name: 'CREATE', exact: true }).click();
    await dialog(page).last().getByRole('button', { name: 'CREATE', exact: true }).click();
    await page.getByText('Workspace synthetic-new created').waitFor();
    const created = calls.find((c) => c.method === 'POST' && c.path === '/v3/workspaces' && c.body?.id === 'synthetic-new');
    assert.deepEqual(created.body, { id: 'synthetic-new' });

    assert.deepEqual(calls.filter((c) => EXPERIMENTAL.test(c.path)).map((c) => c.path), [], `${key}: no experimental route`);
    assert.equal(calls.filter((c) => c.method === 'DELETE').length, 0, `${key}: nothing deleted`);
    await context.close();
    console.log(`${key}: ok`);
  }

  // --- Phone layout on 3.8.0 -------------------------------------------------------
  {
    const { context, page } = await contextFor('3.8.0', { width: 390, height: 844 });
    await page.goto(`${base}/#/overview`);
    await page.getByText('≈950,000', { exact: true }).first().waitFor();
    await noOverflow(page, 'phone overview');
    await shot(page, 'phone-overview');
    await page.goto(`${base}/#/conclusions`);
    await page.getByText('151+ total', { exact: true }).waitFor();
    await noOverflow(page, 'phone conclusions');
    await context.close();
  }

  assert.deepEqual(unexpected, [], 'every request was in the fixture');
  assert.deepEqual(errors, [], 'no page errors');
  assert.deepEqual(overflows, [], 'no horizontal overflow');
  console.log(`honcho 3.8 UI checks passed${captures ? `; screenshots in ${output}` : ''}`);
} finally {
  await browser.close();
}
