import { Body, Controller, Get, Inject, Param, Patch, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { LeadCustomStatusCreateSchema, LeadCustomStatusPatchSchema } from '@crm/contracts';
import type { Core, UserActor } from '../core';
import { Actor, CORE, parse, send, UuidPipe as uuid } from './common';

/** Lid statuslari («Настройки → Статусы»). Ro'yxat — barcha rollar; o'zgartirish — faqat administrator (lead_statuses.manage). */
@Controller('api/v1/lead-statuses')
export class LeadStatusesController {
  constructor(@Inject(CORE) private readonly core: Core) {}

  @Get()
  async list(@Actor() actor: UserActor, @Res() res: Response) {
    send(res, 200, await this.core.leadStatuses.list(actor));
  }

  @Post()
  async create(@Actor() actor: UserActor, @Body() body: unknown, @Res() res: Response) {
    send(res, 201, await this.core.leadStatuses.create(actor, parse(LeadCustomStatusCreateSchema, body)));
  }

  @Patch(':id')
  async update(@Actor() actor: UserActor, @Param('id', uuid) id: string, @Body() body: unknown, @Res() res: Response) {
    send(res, 200, await this.core.leadStatuses.update(actor, id, parse(LeadCustomStatusPatchSchema, body)));
  }
}
