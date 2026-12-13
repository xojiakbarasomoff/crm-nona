'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type MouseEvent } from 'react';
import { LEAD_STATUS_LABELS, LEAD_TYPE_LABELS, SOURCE_GROUP_LABELS, fmtDateTime, rememberLeadsQuery, sourceGroupOf, useApi, useLeadStatuses } from '../../../lib/api';
import { Async, Badge, Field, InstagramIconLink, Initials, LeadStatusBadge, TargetBadge } from '../../../components/ui';
import { NewLeadForm } from '../../../components/manual-lead';
import { canDo, useMe } from '../../../components/shell';

interface LeadRow {
  id: string;
  name: string;
  stage: string;
  customStatusId?: string | null;
  leadType: string;
  firstSource: string;
  createdAt: string;
  ownerId: string | null;
  slaBreachedAt: string | null;
  firstHumanActionAt: string | null;
  contactInstagramUsername: string | null;
  fromAd: boolean;
  deletedAt: string | null;
}

const FILTER_KEYS = ['status', 'sourceGroup', 'leadType', 'fromAd', 'deleted', 'search'] as const;
type Filters = Record<(typeof FILTER_KEYS)[number], string>;
const EMPTY: Filters = { status: '', sourceGroup: '', leadType: '', fromAd: '', deleted: '', search: '' };

export default function LeadsPage() {
  const router = useRouter();
  const me = useMe();
  const canRestore = canDo(me, 'leads.restore');
  // Фильтры живут в адресе (/leads?status=…): возврат из карточки и обновление страницы их не сбрасывают.
  const [f, setF] = useState<Filters | null>(null);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const next = Object.fromEntries(FILTER_KEYS.map((k) => [k, p.get(k) ?? ''])) as Filters;
    if (!canRestore) next.deleted = '';
    setF(next);
  }, [canRestore]);
  const filterQs = f ? new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString() : '';
  useEffect(() => {
    if (!f) return;
    window.history.replaceState(window.history.state, '', `/leads${filterQs ? `?${filterQs}` : ''}`);
    rememberLeadsQuery(filterQs);
  }, [f, filterQs]);
  const [cursor, setCursor] = useState<string | undefined>();
  const [creating, setCreating] = useState(false);
  const set = (k: keyof Filters, v: string) => {
    setCursor(undefined);
    setF((s) => ({ ...(s ?? EMPTY), [k]: v }));
  };
  // Статус из настроек хранится в фильтре как «c:<id>» и уходит на сервер как customStatusId.
  const apiFilters = Object.entries(f ?? {})
    .filter(([, v]) => v)
    .map(([k, v]) => (k === 'status' && v.startsWith('c:') ? ['customStatusId', v.slice(2)] : [k, v]));
  const q = new URLSearchParams({ limit: '50', ...Object.fromEntries(apiFilters), ...(cursor ? { cursor } : {}) });
  const state = useApi<{ items: LeadRow[]; nextCursor: string | null }>(f ? `/api/v1/leads?${q}` : null);
  const statuses = useLeadStatuses();
  const statusOptions: Record<string, string> = { ...LEAD_STATUS_LABELS, ...Object.fromEntries((statuses.data?.items ?? []).filter((s) => s.status === 'active').map((s) => [`c:${s.id}`, s.name])) };
  const team = useApi<{ items: Array<{ id: string; fullName: string }> }>('/api/v1/team');
  const name = (id: string | null) => team.data?.items.find((u) => u.id === id)?.fullName ?? (id ? '—' : 'Не назначен');
  // Вся строка открывает карточку; ссылки внутри строки (Instagram) работают сами по себе.
  const openRow = (e: MouseEvent, id: string) => {
    if ((e.target as HTMLElement).closest('a, button')) return;
    router.push(`/leads/${id}`);
  };

  return (
    <>
      <div className="page-title-row">
        <h1>Лиды</h1>
        <button className="btn" type="button" onClick={() => setCreating((v) => !v)}>
          + Создать лид
        </button>
      </div>
      {creating && <NewLeadForm onClose={() => setCreating(false)} />}
      <section className="card filters" aria-label="Фильтры">
        {(
          [
            ['status', 'Статус', statusOptions],
            ['sourceGroup', 'Источник', SOURCE_GROUP_LABELS],
            ['leadType', 'Тип лида', LEAD_TYPE_LABELS],
          ] as const
        ).map(([key, label, labels]) => (
          <Field key={key} label={label}>
            <select value={f?.[key] ?? ''} onChange={(e) => set(key, e.target.value)}>
              <option value="">Все</option>
              {Object.entries(labels).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
        ))}
        <Field label="Реклама">
          <span className="check-filter">
            <input type="checkbox" checked={f?.fromAd === 'true'} onChange={(e) => set('fromAd', e.target.checked ? 'true' : '')} />
            Только из рекламы
          </span>
        </Field>
        {canRestore && (
          <Field label="Корзина">
            <span className="check-filter">
              <input type="checkbox" checked={f?.deleted === 'true'} onChange={(e) => set('deleted', e.target.checked ? 'true' : '')} />
              Удалённые лиды
            </span>
          </Field>
        )}
        <Field label="Поиск">
          <input type="search" value={f?.search ?? ''} onChange={(e) => set('search', e.target.value)} placeholder="Имя, телефон или @username" />
        </Field>
      </section>
      <Async state={state} isEmpty={(d) => d.items.length === 0}>
        {(d) => (
          <div className="card table-card">
            <div className="table-wrap">
              <table className="leads-table">
                <thead>
                  <tr>
                    <th>Клиент</th>
                    <th>Статус</th>
                    <th>Источник</th>
                    <th>Тип</th>
                    <th>Ответственный</th>
                    <th>Создан</th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((l) => {
                    const ig = l.contactInstagramUsername;
                    const handle = ig ? `@${ig}` : null;
                    const sla = l.slaBreachedAt && !l.firstHumanActionAt;
                    return (
                      <tr key={l.id} className="lead-row" onClick={(e) => openRow(e, l.id)}>
                        <td>
                          <div className="lead-cell">
                            <Initials name={l.name} />
                            <div className="lead-cell-text">
                              <Link href={`/leads/${l.id}`} className="lead-name">
                                {l.name}
                              </Link>
                              {((handle && l.name !== handle) || sla) && (
                                <div className="lead-sub">
                                  {handle && l.name !== handle ? <span>{handle}</span> : null}
                                  {sla ? <span className="sla-flag">Срок ответа нарушен</span> : null}
                                </div>
                              )}
                            </div>
                            {ig && <InstagramIconLink username={ig} />}
                            <TargetBadge show={l.fromAd} />
                            {l.deletedAt ? <Badge tone="bad">Удалён</Badge> : null}
                          </div>
                        </td>
                        <td>
                          <LeadStatusBadge stage={l.stage} customStatusId={l.customStatusId} statuses={statuses.data?.items} />
                        </td>
                        <td>{SOURCE_GROUP_LABELS[sourceGroupOf(l.firstSource)]}</td>
                        <td>{LEAD_TYPE_LABELS[l.leadType] ?? '—'}</td>
                        <td>{name(l.ownerId)}</td>
                        <td className="nowrap">{fmtDateTime(l.createdAt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {d.nextCursor && (
              <div className="card-foot">
                <button className="btn secondary" type="button" onClick={() => setCursor(d.nextCursor!)}>
                  Следующая страница
                </button>
              </div>
            )}
          </div>
        )}
      </Async>
    </>
  );
}
