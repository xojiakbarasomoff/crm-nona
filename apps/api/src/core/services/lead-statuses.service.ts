import type { LeadStatus as LeadStatusRow } from '@crm/database';
import { LEAD_STATUS_LABELS_RU, type CustomStatusColor } from '@crm/domain';
import { audit } from '../audit';
import type { CoreDeps, UserActor } from '../context';
import { conflict, isPgUniqueViolation, unprocessable } from '../errors';
import { assertFound, requireCap } from '../scope';

export function serializeLeadStatus(s: LeadStatusRow) {
  return { id: s.id, name: s.name, color: s.color as CustomStatusColor, sortOrder: s.sortOrder, status: s.status as 'active' | 'archived', version: s.version };
}

const NAME_TAKEN = 'Статус с таким названием уже есть';
const BUILTIN_NAMES = new Set(Object.values(LEAD_STATUS_LABELS_RU).map((n) => n.toLowerCase()));

/**
 * Administrator qo'shadigan lid statuslari («Настройки → Статусы»).
 * - Ro'yxat barcha rollarga ochiq (menejer lid kartasida tanlaydi, filtr va belgilar uchun).
 * - Qo'shish / nomi va rangini o'zgartirish / arxivlash — faqat `lead_statuses.manage` (administrator).
 * - Status o'chirilmaydi: arxivdagi status yangi tanlovga chiqmaydi, lekin unga ega lidlarda ko'rinib turadi.
 */
export class LeadStatusesService {
  constructor(private readonly d: CoreDeps) {}

  async list(actor: UserActor) {
    const rows = await this.d.prisma.leadStatus.findMany({ where: { companyId: actor.companyId }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], take: 200 });
    return { items: rows.map(serializeLeadStatus) };
  }

  async create(actor: UserActor, input: { name: string; color: CustomStatusColor }) {
    requireCap(actor, 'lead_statuses.manage');
    const name = input.name.trim();
    if (BUILTIN_NAMES.has(name.toLowerCase())) throw conflict('LEAD_STATUS_NAME_EXISTS', NAME_TAKEN);
    try {
      return await this.d.prisma.$transaction(async (tx) => {
        const last = await tx.leadStatus.aggregate({ where: { companyId: actor.companyId }, _max: { sortOrder: true } });
        const s = await tx.leadStatus.create({ data: { companyId: actor.companyId, name, color: input.color, sortOrder: (last._max.sortOrder ?? 0) + 10 } });
        await audit(tx, actor, { entityType: 'lead_status', entityId: s.id, action: 'created', newValue: { name: s.name, color: s.color } });
        return serializeLeadStatus(s);
      });
    } catch (err) {
      if (isPgUniqueViolation(err)) throw conflict('LEAD_STATUS_NAME_EXISTS', NAME_TAKEN);
      throw err;
    }
  }

  async update(actor: UserActor, id: string, patch: { version: number; name?: string; color?: CustomStatusColor; sortOrder?: number; status?: 'active' | 'archived' }) {
    requireCap(actor, 'lead_statuses.manage');
    const { version, ...fields } = patch;
    if (fields.name !== undefined) {
      fields.name = fields.name.trim();
      if (BUILTIN_NAMES.has(fields.name.toLowerCase())) throw conflict('LEAD_STATUS_NAME_EXISTS', NAME_TAKEN);
    }
    if (!Object.values(fields).some((v) => v !== undefined)) throw unprocessable('NOTHING_TO_UPDATE', 'Нет изменений');
    try {
      return await this.d.prisma.$transaction(async (tx) => {
        const before = assertFound(await tx.leadStatus.findFirst({ where: { id, companyId: actor.companyId } }), 'Статус');
        const data: Record<string, unknown> = { version: { increment: 1 } };
        for (const [k, v] of Object.entries(fields)) if (v !== undefined) data[k] = v;
        const res = await tx.leadStatus.updateMany({ where: { id, companyId: actor.companyId, version }, data });
        if (res.count !== 1) throw conflict('VERSION_CONFLICT', 'Данные изменены другим пользователем. Обновите страницу.');
        const after = await tx.leadStatus.findUniqueOrThrow({ where: { id } });
        const action = fields.status && fields.status !== before.status ? (fields.status === 'archived' ? 'archived' : 'restored') : 'updated';
        await audit(tx, actor, { entityType: 'lead_status', entityId: id, action, oldValue: { name: before.name, color: before.color, sortOrder: before.sortOrder, status: before.status }, newValue: fields });
        return serializeLeadStatus(after);
      });
    } catch (err) {
      if (isPgUniqueViolation(err)) throw conflict('LEAD_STATUS_NAME_EXISTS', NAME_TAKEN);
      throw err;
    }
  }
}
