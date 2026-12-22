import { SplitMethod } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class PayerInputDto {
  @IsString()
  userId!: string;

  @IsString()
  paidAmountMinor!: string; // BigInt string
}

export class SplitInputDto {
  @IsString()
  userId!: string;

  @IsOptional()
  @IsString()
  owedAmountMinor?: string; // For UNEQUAL / CUSTOM

  @IsOptional()
  @IsInt()
  @Min(0)
  percentageBps?: number; // For PERCENTAGE (10000 = 100.00%)

  @IsOptional()
  @IsNumber()
  @Min(0)
  shareWeight?: number; // For SHARES (supports decimals like 0.5, 1, 2)

  @IsOptional()
  @IsBoolean()
  isParticipant?: boolean; // For SELECTED
}

export class CreateExpenseDto {
  @IsString()
  groupId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(160)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsString()
  amountMinor!: string; // Positive integer minor units as string

  @IsOptional()
  @IsString()
  @Length(3, 3)
  currencyCode?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  category!: string;

  @IsDateString()
  expenseDate!: string;

  @IsEnum(SplitMethod)
  splitMethod!: SplitMethod;

  @IsOptional()
  @IsBoolean()
  isPersonalOnly?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PayerInputDto)
  payers!: PayerInputDto[];

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SplitInputDto)
  splits!: SplitInputDto[];
}

export class ReverseExpenseDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;
}

export class UpdateExpenseDto {
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsString()
  amountMinor!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  category!: string;

  @IsDateString()
  expenseDate!: string;

  @IsEnum(SplitMethod)
  splitMethod!: SplitMethod;

  @IsOptional()
  @IsBoolean()
  isPersonalOnly?: boolean;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PayerInputDto)
  payers!: PayerInputDto[];

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SplitInputDto)
  splits!: SplitInputDto[];
}

export class ReportExpenseDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}
