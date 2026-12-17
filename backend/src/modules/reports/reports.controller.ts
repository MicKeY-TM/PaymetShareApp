import { Controller, Get, Param, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ReportsService } from './reports.service';

@Controller('reports')
@UseGuards(JwtAuthGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('group/:groupId')
  async groupReport(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Query('year') year?: string,
    @Query('month') month?: string,
  ) {
    return this.reportsService.getGroupReport(
      groupId,
      user.userId,
      year ? Number(year) : undefined,
      month ? Number(month) : undefined,
    );
  }

  @Get('group/:groupId/export')
  async exportGroupReport(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Query('format') format: 'csv' | 'xlsx' | 'pdf' = 'csv',
    @Query('year') year: string | undefined,
    @Query('month') month: string | undefined,
    @Res() res: Response,
  ) {
    const report = await this.reportsService.getGroupReport(
      groupId,
      user.userId,
      year ? Number(year) : undefined,
      month ? Number(month) : undefined,
    );

    if (format === 'xlsx') {
      const buf = await this.reportsService.toExcelBuffer('Group Expenses', report.rows);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader('Content-Disposition', `attachment; filename="group-${groupId}.xlsx"`);
      return res.send(buf);
    }

    if (format === 'pdf') {
      const buf = await this.reportsService.toPdfBuffer('Group Expenses', report.rows);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="group-${groupId}.pdf"`);
      return res.send(buf);
    }

    const csv = this.reportsService.toCsv(report.rows);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="group-${groupId}.csv"`);
    return res.send(csv);
  }

  @Get('personal')
  personalReport(
    @CurrentUser() user: AuthUser,
    @Query('year') year?: string,
    @Query('month') month?: string,
  ) {
    return this.reportsService.getPersonalReport(
      user.userId,
      year ? Number(year) : undefined,
      month ? Number(month) : undefined,
    );
  }

  @Get('personal/export')
  async exportPersonalReport(
    @CurrentUser() user: AuthUser,
    @Query('format') format: 'csv' | 'xlsx' | 'pdf' = 'csv',
    @Query('year') year: string | undefined,
    @Query('month') month: string | undefined,
    @Res() res: Response,
  ) {
    const report = await this.reportsService.getPersonalReport(
      user.userId,
      year ? Number(year) : undefined,
      month ? Number(month) : undefined,
    );

    if (format === 'xlsx') {
      const buf = await this.reportsService.toExcelBuffer('Personal Finance', report.rows);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader('Content-Disposition', 'attachment; filename="personal-finance.xlsx"');
      return res.send(buf);
    }

    if (format === 'pdf') {
      const buf = await this.reportsService.toPdfBuffer('Personal Finance', report.rows);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="personal-finance.pdf"');
      return res.send(buf);
    }

    const csv = this.reportsService.toCsv(report.rows);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="personal-finance.csv"');
    return res.send(csv);
  }
}
