// Synthetic browser checks for Honcho 3.7 support: webhook event types, dream
// day filters, the peer-card history note, and the search time budget, and no
// control for 3.7's experimental auto workspaces and ingest API (Plastic Labs
// asks clients to leave experimental features alone). Runs a 3.7.0 server, a
// 3.6.2 server, a build from main that reports 3.6.1 with webhook event types
// only, a server with an unparseable version, and a 3.7.0 server whose selected
// workspace is a regular one.
// Every data request is intercepted; nothing can reach a real Honcho server or
// another origin.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const base = process.env.DASHBOARD_TEST_URL ?? 'http://127.0.0.1:3108';
const output = process.env.DASHBOARD_TEST_OUTPUT ?? `${process.env.TMPDIR ?? '.'}/honcho37-dashboard-review`;
const captures = process.env.DASHBOARD_TEST_CAPTURES !== '0';
await mkdir(output, { recursive: true });

const date = '2026-11-30T16:00:00Z';
const pageOf = (items, total = items.length, page = 1, size = 50) => ({ items, total, page, size, pages: Math.max(1, Math.ceil(total / size)) });
const AUTO_WS = 'synthetic-imports';
const REGULAR_WS = 'synthetic-workspace';

// /openapi.json evidence, as published at each tag.
const PRUNED_370 = 'When retention first deleted some of this run\'s changes. Null unless a retention window (`DREAM_HISTORY_RETENTION_DAYS`, unset by default) pruned the run.';
const CARD_PATH = '/v3/workspaces/{workspace_id}/peers/{peer_id}/card';
const CARD_370 = 'Set a peer card for a specific peer relationship. The cards dreams recorded for this pair in Representation History are deleted.';
const SCHEMA_362 = {
  Conclusion: { properties: { id: {}, source_ids: {}, source_message_ids: {} } },
  Page_Conclusion_: { properties: { items: {}, total: { type: 'integer', description: "exact up to the server's PAGINATION_COUNT_LIMIT" } } },
  DreamRun: { properties: { id: {}, pruned_at: { description: 'When retention first deleted some of this run\'s changes.' } } },
  DreamRunDetail: { properties: { id: {} } },
  DreamRunList: { properties: { observer_id: {}, observed_id: {} } },
  WebhookEndpoint: { properties: { id: {}, url: {} } },
  WebhookEndpointCreate: { properties: { url: {} } },
  Workspace: { properties: { id: {} } },
  WorkspaceCreate: { properties: { name: {} } },
};
const WEBHOOK_370 = {
  WebhookEndpoint: { properties: { id: {}, url: {}, event_types: {} } },
  WebhookEndpointCreate: { properties: { url: {}, event_types: { anyOf: [{ type: 'array', minItems: 1, items: { type: 'string', const: 'queue.empty' } }, { type: 'null' }] } } },
};
const SCHEMA_370 = {
  ...SCHEMA_362,
  ...WEBHOOK_370,
  DreamRun: { properties: { id: {}, pruned_at: { description: PRUNED_370 } } },
  DreamRunList: { properties: { observer_id: {}, observed_id: {}, filters: {} } },
  Workspace: { properties: { id: {}, auto: {} } },
  WorkspaceCreate: { properties: { name: {}, auto: {} } },
  SessionPeerConfigInput: { properties: { observe_me: {}, observe_others: {}, joined_at: {} } },
  IngestStatus: { properties: { records: {} } },
};
const SERVERS = {
  '3.7.0': { version: '3.7.0', schemas: SCHEMA_370, paths: { [CARD_PATH]: { put: { description: CARD_370 } } }, v37: true, events: true, active: AUTO_WS },
  '3.6.2': { version: '3.6.2', schemas: SCHEMA_362, v37: false, events: false, active: REGULAR_WS },
  // Built from main after 3.6.1: webhook event types and nothing else from 3.7.
  main: { version: '3.6.1', schemas: { ...SCHEMA_362, ...WEBHOOK_370 }, v37: false, events: true, active: REGULAR_WS },
  unknown: { version: 'development', schemas: {}, v37: false, events: false, active: REGULAR_WS, notice: /Server version is unverified/ },
  // A 3.7.0 server with a regular workspace selected.
  regular: { version: '3.7.0', schemas: SCHEMA_370, paths: { [CARD_PATH]: { put: { description: CARD_370 } } }, v37: true, events: true, active: REGULAR_WS },
};

function fixture(server) {
  const workspaces = [
    { id: AUTO_WS, metadata: {}, configuration: {}, created_at: date, ...(server.v37 ? { auto: true } : {}) },
    { id: REGULAR_WS, metadata: {}, configuration: {}, created_at: date, ...(server.v37 ? { auto: false } : {}) },
  ];
  const peers = [
    { id: 'alice', workspace_id: server.active, metadata: {}, configuration: { observe_me: true }, created_at: date },
    { id: 'u_ada', workspace_id: server.active, metadata: {}, configuration: { observe_me: true }, created_at: date },
  ];
  const sessions = [{ id: 'session-1', workspace_id: server.active, metadata: {}, configuration: {}, is_active: true, created_at: date }];
  const webhooks = [
    { id: 'wh-all', workspace_id: server.active, url: 'https://hooks.example.test/all', created_at: date, ...(server.events ? { event_types: null } : {}) },
    { id: 'wh-queue', workspace_id: server.active, url: 'https://hooks.example.test/queue', created_at: date, ...(server.events ? { event_types: ['queue.empty'] } : {}) },
  ];
  return { workspaces, peers, sessions, webhooks };
}

const browser = await chromium.launch({ headless: true });
const unexpected = [];
const errors = [];
const overflows = [];

async function contextFor(key, viewport) {
  const server = SERVERS[key];
  const data = fixture(server);
  const W = `/v3/workspaces/${server.active}`;
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  await context.addInitScript(({ ws }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('honcho-dashboard:instances', JSON.stringify([{ id: 'synthetic', name: 'Synthetic fixture', baseUrl: 'http://synthetic.invalid:8000' }]));
    localStorage.setItem('honcho-dashboard:activeId', 'synthetic');
    localStorage.setItem('honcho-dashboard:activeWorkspaceId', ws);
    localStorage.setItem('honcho-dashboard:theme', 'dark');
    localStorage.setItem('honcho-dashboard:writeActions', 'true');
  }, { ws: server.active });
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
    calls.push({ method, path, query: url.search, body });
    const reply = (json, status = 200) => route.fulfill({ json, status });
    if (path === '/openapi.json') return reply({ info: { version: server.version }, paths: server.paths ?? {}, components: { schemas: server.schemas } });
    if (path === '/health') return reply({ status: 'ok' });
    if (path === '/deriver/metrics') return reply({ detail: 'No measurement' }, 404);
    if (path === '/v3/workspaces/list') return reply(pageOf(data.workspaces));
    if (path === '/v3/workspaces' && method === 'POST') {
      const known = data.workspaces.find((w) => w.id === body?.id);
      if (known) return reply(known);
      if (body?.id === 'synthetic-new') return reply({ id: body.id, metadata: {}, configuration: {}, created_at: date, ...(server.v37 ? { auto: false } : {}) });
      unexpected.push(`${key}: get-or-create of unknown workspace ${body?.id}`);
      return reply({ detail: 'unknown' }, 404);
    }
    if (path === `${W}/peers/list`) return reply(pageOf(data.peers));
    if (path === `${W}/peers` && method === 'POST') {
      const peer = data.peers.find((p) => p.id === body?.id);
      if (!peer) unexpected.push(`${key}: get-or-create of unknown peer ${body?.id}`);
      return reply(peer ?? {});
    }
    const peerPut = path.match(new RegExp(`^${W}/peers/([\\w-]+)$`));
    if (peerPut && method === 'PUT') return reply({ ...data.peers.find((p) => p.id === peerPut[1]), configuration: body?.configuration ?? {} });
    if (/\/peers\/[\w-]+\/sessions$/.test(path)) return reply(pageOf(data.sessions));
    if (/\/peers\/[\w-]+\/card$/.test(path) && method === 'GET') return reply({ peer_card: ['IDENTITY: Name: Alice'] });
    if (/\/peers\/[\w-]+\/card$/.test(path) && method === 'PUT') return reply({ peer_card: body?.peer_card ?? [] });
    if (path === `${W}/sessions/list`) return reply(pageOf(data.sessions));
    if (path === `${W}/conclusions/list`) return reply(pageOf([]));
    if (path === `${W}/scopes/list`) return reply(pageOf([]));
    if (path === `${W}/queue/status`) return reply({ total_work_units: 0, completed_work_units: 0, in_progress_work_units: 0, pending_work_units: 0 });
    if (path === `${W}/dreams/list` && method === 'POST') return reply({ ...pageOf([]), size: 20 });
    if (path === `${W}/webhooks` && method === 'GET') return reply(pageOf(data.webhooks));
    if (path === `${W}/webhooks` && method === 'POST') return reply({ id: 'wh-new', workspace_id: server.active, url: body?.url, created_at: date, event_types: body?.event_types ?? null });
    if (path === `${W}/search` && method === 'POST') return reply({ detail: 'Search timed out' }, 504);
    if (path.startsWith('/api/operator/')) return reply({ available: false, reason: 'Synthetic test has no operator DB' });
    unexpected.push(`${key}: ${method} ${path}${url.search}`);
    return reply({ detail: 'Not in fixture' }, 404);
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${key}: ${e.message}`));
  return { context, page, calls, W };
}

const dialog = (page) => page.getByRole('dialog');
const main = (page) => page.locator('main');
async function noOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (overflow > 1) overflows.push(`${label}: ${overflow}px`);
}
async function shot(page, name) {
  if (!captures) return;
  // Panels fade in; let them settle so the image shows the page as read.
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${output}/${name}.png`, fullPage: true });
}
async function confirmWith(page, label) {
  await dialog(page).last().getByRole('button', { name: label, exact: true }).click();
}

try {
  for (const key of Object.keys(SERVERS)) {
    const server = SERVERS[key];
    const { context, page, calls, W } = await contextFor(key, { width: 1440, height: 1000 });

    // --- No IMPORTS page and no ingest request -------------------------------------
    await page.goto(`${base}/#/overview`);
    await page.getByRole('navigation').getByRole('button', { name: 'OVERVIEW' }).waitFor();
    assert.equal(await page.getByRole('navigation').getByRole('button', { name: 'IMPORTS' }).count(), 0, `${key}: no IMPORTS page`);

    // --- WORKSPACES: an auto workspace reads like any other, and none is created -----
    await page.goto(`${base}/#/workspaces`);
    await page.getByText(`[ ${AUTO_WS.toUpperCase()} ]`, { exact: true }).waitFor();
    assert.equal(await main(page).getByText('auto', { exact: true }).count(), 0, `${key}: no auto chip`);
    await main(page).getByRole('button', { name: 'NEW_WORKSPACE', exact: true }).click();
    assert.equal(await dialog(page).getByRole('checkbox', { name: /Auto workspace/ }).count(), 0, `${key}: no AUTO option`);
    await dialog(page).getByRole('textbox').fill('synthetic-new');
    await dialog(page).getByRole('button', { name: 'CREATE', exact: true }).click();
    await confirmWith(page, 'CREATE');
    await page.getByText('Workspace synthetic-new created').waitFor();
    const created = calls.filter((c) => c.method === 'POST' && c.path === '/v3/workspaces').find((c) => c.body?.id === 'synthetic-new');
    assert.deepEqual(created.body, { id: 'synthetic-new' });

    // --- WEBHOOKS: event types --------------------------------------------------
    await page.goto(`${base}/#/webhooks`);
    await main(page).getByText('https://hooks.example.test/queue', { exact: true }).waitFor();
    const editButtons = main(page).getByRole('button', { name: /^Edit event types for / });
    assert.equal(await editButtons.count(), server.events ? 2 : 0, `${key}: EVENTS only with subscriptions`);
    if (server.events) {
      assert.ok(await main(page).getByText('queue.empty', { exact: true }).first().isVisible());
      assert.ok(await main(page).getByText('all events', { exact: true }).first().isVisible());
      await shot(page, `${key}-webhooks`);
      await main(page).getByRole('button', { name: 'Edit event types for https://hooks.example.test/all' }).click();
      await dialog(page).getByRole('checkbox', { name: 'ALL_EVENTS' }).uncheck();
      assert.equal(await dialog(page).getByRole('checkbox', { name: 'queue.empty' }).getAttribute('aria-checked'), 'true');
      await dialog(page).getByRole('button', { name: 'SAVE', exact: true }).click();
      assert.match(await dialog(page).last().innerText(), /already\s+registered/);
      await confirmWith(page, 'UPDATE');
      await page.getByText('Webhook updated').waitFor();
    }
    await main(page).getByRole('button', { name: 'NEW_WEBHOOK', exact: true }).first().click();
    await dialog(page).getByRole('textbox').fill('https://hooks.example.test/new');
    await dialog(page).getByRole('button', { name: 'CREATE_WEBHOOK', exact: true }).click();
    await confirmWith(page, 'CREATE');
    await page.getByText('Webhook created').waitFor();
    const hookBodies = calls.filter((c) => c.method === 'POST' && c.path === `${W}/webhooks`).map((c) => c.body);
    assert.deepEqual(hookBodies, server.events
      ? [{ url: 'https://hooks.example.test/all', event_types: ['queue.empty'] }, { url: 'https://hooks.example.test/new', event_types: null }]
      : [{ url: 'https://hooks.example.test/new' }]);

    // --- DREAMS: day filters ------------------------------------------------------
    if (key !== 'unknown') {
      await page.goto(`${base}/#/dreams?from=2026-11-01&to=2026-11-30`);
      await page.getByText('No dreams', { exact: false }).waitFor();
      const list = calls.filter((c) => c.path.endsWith('/dreams/list')).at(-1);
      if (server.v37) {
        assert.deepEqual(list.body, { filters: { started_at: { gte: '2026-11-01T00:00:00.000Z', lte: '2026-11-30T23:59:59.999Z' } } });
        assert.match(await main(page).innerText(), /No dreams started from 2026-11-01 to 2026-11-30 \(UTC\)\./);
        assert.equal(await main(page).getByLabel(/Started on or after this day, UTC/).inputValue(), '2026-11-01');
        await shot(page, `${key}-dreams-dated`);
        // A reversed range stops the list request only; scheduling and the peer filters stay.
        const listsBefore = calls.filter((c) => c.path.endsWith('/dreams/list')).length;
        await page.goto(`${base}/#/dreams?from=2026-11-30&to=2026-11-01`);
        await main(page).getByRole('button', { name: 'CLEAR_DATES', exact: true }).waitFor();
        await main(page).getByRole('button', { name: 'SCHEDULE_DREAM', exact: true }).first().waitFor();
        await main(page).locator('button[aria-haspopup="listbox"]').filter({ hasText: 'every observer' }).click();
        await page.getByRole('option', { name: 'alice', exact: true }).waitFor();
        await page.keyboard.press('Escape');
        assert.equal(calls.filter((c) => c.path.endsWith('/dreams/list')).length, listsBefore, `${key}: no list request for a reversed range`);
      } else {
        assert.deepEqual(list.body ?? {}, {}, `${key}: no filters sent to a server without them`);
        assert.match(await main(page).innerText(), /Day filters need Honcho 3\.7\+/);
      }
    }

    // --- Peer card: the history note on 3.7 ------------------------------------------
    await page.goto(`${base}/#/peers`);
    await main(page).locator('button[aria-controls]').filter({ hasText: 'alice' }).first().click();
    await main(page).getByRole('button', { name: /EDIT_CARD/ }).click();
    await main(page).getByRole('button', { name: 'SAVE_CARD', exact: true }).click();
    const cardConfirm = await dialog(page).last().innerText();
    if (server.v37) assert.match(cardConfirm, /deletes the versions of this card that dreams recorded/);
    else assert.doesNotMatch(cardConfirm, /Representation History/);
    await dialog(page).last().getByRole('button', { name: 'CANCEL', exact: true }).click();

    // --- SEARCH: a 504 explains the time budget -------------------------------------
    await page.goto(`${base}/#/search`);
    await main(page).getByRole('textbox').first().fill('deploy window');
    await main(page).getByRole('textbox').first().press('Enter');
    await page.getByText(/DB_SEARCH_STATEMENT_TIMEOUT_MS, 60 seconds by default/).waitFor();

    assert.equal(calls.filter((c) => c.method === 'DELETE').length, 0, `${key}: nothing deleted`);
    assert.equal(calls.filter((c) => c.path.includes('/ingest')).length, 0, `${key}: no ingest request`);
    await context.close();
    console.log(`${key}: ok`);
  }

  // --- Phone layout on 3.7.0 ------------------------------------------------------
  {
    const { context, page } = await contextFor('3.7.0', { width: 390, height: 844 });
    await page.goto(`${base}/#/webhooks`);
    await page.getByText('https://hooks.example.test/queue', { exact: true }).waitFor();
    await noOverflow(page, 'phone webhooks');
    await shot(page, 'phone-webhooks');
    await page.goto(`${base}/#/dreams?from=2026-11-01&to=2026-11-30`);
    await page.getByText('No dreams', { exact: false }).waitFor();
    await noOverflow(page, 'phone dreams');
    await context.close();
  }

  assert.deepEqual(unexpected, [], 'every request was in the fixture');
  assert.deepEqual(errors, [], 'no page errors');
  assert.deepEqual(overflows, [], 'no horizontal overflow');
  console.log(`honcho 3.7 UI checks passed${captures ? `; screenshots in ${output}` : ''}`);
} finally {
  await browser.close();
}
