import { PersonalDebtDirection, PersonalTransactionType } from '@prisma/client';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreatePersonalCategoryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  name!: string;

  @IsEnum(PersonalTransactionType)
  type!: PersonalTransactionType;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  color?: string;
}

export class CreatePersonalTransactionDto {
  @IsEnum(PersonalTransactionType)
  type!: PersonalTransactionType;

  @IsOptional()
  @IsString()
  categoryId?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(160)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsString()
  amountMinor!: string;

  @IsOptional()
  @IsString()
  @Length(3, 3)
  currencyCode?: string;

  @IsDateString()
  occurredAt!: string;
}

export class UpsertBudgetDto {
  @IsOptional()
  @IsString()
  categoryId?: string;

  @IsInt()
  @Min(1)
  @Max(12)
  month!: number;

  @IsInt()
  @Min(2000)
  @Max(2100)
  year!: number;

  @IsString()
  limitMinor!: string;

  @IsOptional()
  @IsString()
  @Length(3, 3)
  currencyCode?: string;
}

export class CreateSavingsGoalDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsString()
  targetMinor!: string;

  @IsOptional()
  @IsString()
  @Length(3, 3)
  currencyCode?: string;

  @IsOptional()
  @IsDateString()
  targetDate?: string;
}

export class ContributeSavingsDto {
  @IsString()
  amountMinor!: string;
}

export class CreatePersonalDebtDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  counterparty!: string;

  @IsEnum(PersonalDebtDirection)
  direction!: PersonalDebtDirection;

  @IsString()
  totalMinor!: string;

  @IsOptional()
  @IsString()
  @Length(3, 3)
  currencyCode?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class RecordDebtPaymentDto {
  @IsString()
  amountMinor!: string;
}
