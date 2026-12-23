import { IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

export class CreateSettlementDto {
  @IsString()
  groupId!: string;

  @IsString()
  debtorId!: string;

  @IsString()
  creditorId!: string;

  @IsString()
  amountMinor!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  idempotencyKey!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class MarkPaidDto {
  @IsOptional()
  @IsString()
  amountMinor?: string; // Supports partial payment

  @IsString()
  @MinLength(2)
  @MaxLength(64)
  paymentMethod!: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  paymentRef?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsInt()
  @Min(1)
  version!: number;
}

export class ApproveSettlementDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class RejectSettlementDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsString()
  @MinLength(2)
  @MaxLength(500)
  reason!: string;
}

export class CancelSettlementDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class ReportSettlementDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}
