import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Core } from '../../apps/api/src/core';
import { login, makeApp, makeCore, newLead, type Session } from './helpers';

let core: Core;
let app: INestApplication;
let admin: Session;
let mgr: Session;
let mgrId: string;
const p = () => core.deps.prisma;

beforeAll(async () => {
  core = makeCore();
  app = await makeApp(core);
  admin = await login(app, 'admin@demo.local');
  mgr = await login(app, 'menejer.a@demo.local');
  mgrId = (await p().user.findUniqueOrThrow({ where: { email: 'menejer.a@demo.local' } })).id;
});
afterAll(async () => {
  await app.close();
  await core.close();
});

const uniq = (base: string) => `${base} ${randomUUID().slice(0, 6)}`;
async function createStatus(name: string, color = 'purple') {
  const r = await admin.post('/api/v1/lead-statuses', { name, color });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body as { id: string; name: string; color: string; version: number; status: string };
}
/** Lid menejer A ga tegishli bo'lsin (menejer faqat o'z lidining statusini o'zgartiradi). */
async function mgrLead() {
  const lead = await newLead(app, core);
  return p().lead.update({ where: { id: lead.id }, data: { ownerId: mgrId } });
}
async function setStatus(s: Session, leadId: string, body: { status?: string; customStatusId?: string }) {
  const lead = await p().lead.findUniqueOrThrow({ where: { id: leadId } });
  return s.patch(`/api/v1/leads/${leadId}/status`, { version: lead.version, ...body });
}

describe('статусы из настроек: управляет только администратор', () => {
  it('администратор добавляет статус; менеджер видит список, но не может добавить или изменить', async () => {
    const s = await createStatus(uniq('Договор'));
    expect(s).toMatchObject({ color: 'purple', status: 'active' });
    expect((await mgr.get('/api/v1/lead-statuses')).body.items.some((x: { id: string }) => x.id === s.id)).toBe(true);
    expect((await mgr.post('/api/v1/lead-statuses', { name: uniq('Чужой'), color: 'red' })).status).toBe(403);
    expect((await mgr.patch(`/api/v1/lead-statuses/${s.id}`, { version: s.version, name: 'Взлом' })).status).toBe(403);
    const user = await login(app, 'user@demo.local');
    expect((await user.post('/api/v1/lead-statuses', { name: uniq('Польз'), color: 'red' })).status).toBe(403);
  });

  it('название уникально без учёта регистра и не совпадает со стандартными статусами', async () => {
    const name = uniq('Визит');
    await createStatus(name);
    expect((await admin.post('/api/v1/lead-statuses', { name: name.toUpperCase(), color: 'blue' })).status).toBe(409);
    expect((await admin.post('/api/v1/lead-statuses', { name: 'офис', color: 'blue' })).status).toBe(409);
    expect((await admin.post('/api/v1/lead-statuses', { name: 'Нет', color: 'black' })).status).toBe(422);
  });

  it('переименование и цвет — с версией; скрытый статус не выбирается заново', async () => {
    const s = await createStatus(uniq('Ждёт визу'));
    const r = await admin.patch(`/api/v1/lead-statuses/${s.id}`, { version: s.version, name: `${s.name} (2)`, color: 'teal' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ name: `${s.name} (2)`, color: 'teal', version: s.version + 1 });
    expect((await admin.patch(`/api/v1/lead-statuses/${s.id}`, { version: s.version, name: 'Старая версия' })).status).toBe(409);
    const archived = await admin.patch(`/api/v1/lead-statuses/${s.id}`, { version: r.body.version, status: 'archived' });
    expect(archived.body.status).toBe('archived');
    const lead = await mgrLead();
    expect((await setStatus(mgr, lead.id, { customStatusId: s.id })).status).toBe(422);
  });
});

describe('статус из настроек у лида', () => {
  it('менеджер выбирает статус: лид в работе, статус в карточке, фильтре и истории; стандартный фильтр «В работе» его не показывает', async () => {
    const s = await createStatus(uniq('Встреча'));
    const lead = await mgrLead();
    const r = await setStatus(mgr, lead.id, { customStatusId: s.id });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ stage: 'CONTACTED', customStatusId: s.id });
    expect((await mgr.get(`/api/v1/leads/${lead.id}`)).body.lead.customStatusId).toBe(s.id);
    const inFilter = (await admin.get(`/api/v1/leads?customStatusId=${s.id}&limit=100`)).body.items as Array<{ id: string; customStatusId: string }>;
    expect(inFilter.find((l) => l.id === lead.id)?.customStatusId).toBe(s.id);
    const inProgress = (await admin.get('/api/v1/leads?status=IN_PROGRESS&limit=100')).body.items as Array<{ id: string }>;
    expect(inProgress.some((l) => l.id === lead.id)).toBe(false);
    const ev = await p().leadEvent.findFirstOrThrow({ where: { leadId: lead.id, kind: 'status_change' } });
    expect(ev.reason).toBe(`Новый → ${s.name}`);
    // Повтор того же статуса ничего не меняет.
    const v = r.body.version;
    expect((await setStatus(mgr, lead.id, { customStatusId: s.id })).body.version).toBe(v);
  });

  it('переход на стандартный статус снимает статус из настроек; «В работе» — без смены этапа', async () => {
    const s = await createStatus(uniq('Ждёт оплату'));
    const lead = await mgrLead();
    await setStatus(mgr, lead.id, { customStatusId: s.id });
    let r = await setStatus(mgr, lead.id, { status: 'IN_PROGRESS' });
    expect(r.body).toMatchObject({ stage: 'CONTACTED', customStatusId: null });
    await setStatus(mgr, lead.id, { customStatusId: s.id });
    r = await setStatus(mgr, lead.id, { status: 'NO_ANSWER' });
    expect(r.body).toMatchObject({ stage: 'NO_ANSWER', customStatusId: null });
    r = await setStatus(mgr, lead.id, { customStatusId: s.id });
    expect(r.body).toMatchObject({ stage: 'CONTACTED', customStatusId: s.id });
    r = await setStatus(admin, lead.id, { status: 'SOLD' });
    expect(r.body).toMatchObject({ stage: 'WON', customStatusId: null });
  });

  it('скрытый статус остаётся у лида, где он уже выбран', async () => {
    const s = await createStatus(uniq('Архивный'));
    const lead = await mgrLead();
    await setStatus(mgr, lead.id, { customStatusId: s.id });
    await admin.patch(`/api/v1/lead-statuses/${s.id}`, { version: s.version, status: 'archived' });
    expect((await mgr.get(`/api/v1/leads/${lead.id}`)).body.lead.customStatusId).toBe(s.id);
    const list = (await mgr.get('/api/v1/lead-statuses')).body.items as Array<{ id: string; status: string }>;
    expect(list.find((x) => x.id === s.id)?.status).toBe('archived');
  });

  it('нужно указать ровно одно: стандартный статус или статус из настроек', async () => {
    const s = await createStatus(uniq('Оба'));
    const lead = await mgrLead();
    expect((await setStatus(mgr, lead.id, { status: 'NO_ANSWER', customStatusId: s.id })).status).toBe(422);
    expect((await setStatus(mgr, lead.id, {})).status).toBe(422);
  });
});

describe('панель: быстрый фильтр по статусу из настроек («Думает»)', () => {
  it('показывает все лиды с этим статусом без учёта периода; менеджер видит только свои', async () => {
    const s = await createStatus(uniq('Думает'), 'orange');
    const lead = await mgrLead();
    await setStatus(mgr, lead.id, { customStatusId: s.id });
    // Период в далёком прошлом — лид всё равно найден, потому что фильтр по статусу не ограничен датами.
    const r = await admin.get(`/api/v1/dashboard/leads?from=2020-01-01&to=2020-01-02&customStatusId=${s.id}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.total).toBe(1);
    expect(r.body.items[0]).toMatchObject({ id: lead.id, customStatusId: s.id });
    // Без статуса тот же период лида не показывает.
    const plain = (await admin.get('/api/v1/dashboard/leads?from=2020-01-01&to=2020-01-02')).body.items as Array<{ id: string }>;
    expect(plain.some((l) => l.id === lead.id)).toBe(false);
    expect((await mgr.get(`/api/v1/dashboard/leads?from=2020-01-01&to=2020-01-02&customStatusId=${s.id}`)).body.total).toBe(1);
    const other = await login(app, 'menejer.b@demo.local').catch(() => null);
    if (other) expect((await other.get(`/api/v1/dashboard/leads?from=2020-01-01&to=2020-01-02&customStatusId=${s.id}`)).body.total).toBe(0);
  });
});
