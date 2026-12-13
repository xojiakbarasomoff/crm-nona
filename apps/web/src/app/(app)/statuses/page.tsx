'use client';

import { useState } from 'react';
import { api, CUSTOM_STATUS_COLOR_LABELS, LEAD_STATUS_LABELS, LEAD_STATUS_TONE, useLeadStatuses, type ApiError, type CustomLeadStatus } from '../../../lib/api';
import { Async, Badge, Field, FormError, Section } from '../../../components/ui';
import { canDo, useMe } from '../../../components/shell';

const COLORS = Object.keys(CUSTOM_STATUS_COLOR_LABELS);

/**
 * «Настройки → Статусы»: администратор добавляет свои статусы лида (название и цвет).
 * Стандартные статусы не меняются. Статус не удаляется — его можно скрыть: в новых выборах он не появится,
 * а у лидов, где он уже выбран, останется виден.
 */
export default function StatusesPage() {
  const me = useMe();
  const manage = canDo(me, 'lead_statuses.manage');
  const state = useLeadStatuses();
  const [name, setName] = useState('');
  const [color, setColor] = useState('blue');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      await state.reload();
      return true;
    } catch (e) {
      setError(e as ApiError);
      return false;
    }
  };
  const patch = (s: CustomLeadStatus, body: Record<string, unknown>) => run(() => api(`/api/v1/lead-statuses/${s.id}`, { method: 'PATCH', body: { version: s.version, ...body } }));

  return (
    <>
      <h1>Статусы лидов</h1>
      {!manage && <div className="state denied">Добавлять и менять статусы может только администратор.</div>}
      <FormError error={error} />
      {manage && (
        <Section title="Новый статус">
          <form
            className="form-grid status-new"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name.trim()) return;
              if (await run(() => api('/api/v1/lead-statuses', { method: 'POST', body: { name: name.trim(), color } }))) setName('');
            }}
          >
            <Field label="Название">
              <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Например: Договор подписан" required />
            </Field>
            <Field label="Цвет">
              <select value={color} onChange={(e) => setColor(e.target.value)} aria-label="Цвет">
                {COLORS.map((c) => (
                  <option key={c} value={c}>
                    {CUSTOM_STATUS_COLOR_LABELS[c]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Как будет выглядеть">
              <span className={`badge status c-${color}`}>{name.trim() || 'Новый статус'}</span>
            </Field>
            <button className="btn" type="submit" disabled={!name.trim()}>
              Добавить
            </button>
          </form>
        </Section>
      )}
      <Section title="Свои статусы">
        <Async state={state} isEmpty={(d) => d.items.length === 0}>
          {(d) => (
            <table>
              <thead>
                <tr>
                  <th>Статус</th>
                  <th>Цвет</th>
                  <th>Состояние</th>
                  {manage && <th />}
                </tr>
              </thead>
              <tbody>
                {d.items.map((s) => (
                  <tr key={s.id}>
                    <td>
                      {editing?.id === s.id ? (
                        <form
                          className="row-edit"
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (editing.name.trim() && editing.name.trim() !== s.name && (await patch(s, { name: editing.name.trim() }))) setEditing(null);
                          }}
                        >
                          <input value={editing.name} maxLength={40} onChange={(e) => setEditing({ id: s.id, name: e.target.value })} aria-label="Название статуса" autoFocus />
                          <button className="btn" type="submit">
                            Сохранить
                          </button>
                          <button className="btn ghost" type="button" onClick={() => setEditing(null)}>
                            Отмена
                          </button>
                        </form>
                      ) : (
                        <span className={`badge status c-${s.color}`}>{s.name}</span>
                      )}
                    </td>
                    <td>
                      {manage ? (
                        <select value={s.color} onChange={(e) => patch(s, { color: e.target.value })} aria-label={`${s.name}: цвет`}>
                          {COLORS.map((c) => (
                            <option key={c} value={c}>
                              {CUSTOM_STATUS_COLOR_LABELS[c]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        CUSTOM_STATUS_COLOR_LABELS[s.color]
                      )}
                    </td>
                    <td>{s.status === 'active' ? 'Используется' : <span className="muted">Скрыт</span>}</td>
                    {manage && (
                      <td className="nowrap">
                        {editing?.id !== s.id && (
                          <button className="link-btn" type="button" onClick={() => setEditing({ id: s.id, name: s.name })}>
                            Переименовать
                          </button>
                        )}{' '}
                        <button className="link-btn" type="button" onClick={() => patch(s, { status: s.status === 'active' ? 'archived' : 'active' })}>
                          {s.status === 'active' ? 'Скрыть' : 'Вернуть'}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Async>
        <p className="muted">Скрытый статус не появляется в новых выборах, но остаётся у лидов, где он уже выбран. Удалить статус нельзя — так история лидов не теряется.</p>
      </Section>
      <Section title="Стандартные статусы (не меняются)">
        <div className="row-edit">
          {Object.entries(LEAD_STATUS_LABELS).map(([k, v]) => (
            <Badge key={k} tone={LEAD_STATUS_TONE[k]} className="status">
              {v}
            </Badge>
          ))}
        </div>
      </Section>
    </>
  );
}
