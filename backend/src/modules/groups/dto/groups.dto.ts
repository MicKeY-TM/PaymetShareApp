import { GroupRole, GroupType } from '@prisma/client';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateGroupDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsEnum(GroupType)
  type?: GroupType;

  @IsOptional()
  @IsString()
  @Length(3, 3)
  currencyCode?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(4)
  minorUnitDigits?: number;
}

export class UpdateGroupDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsEnum(GroupType)
  type?: GroupType;

  @IsOptional()
  @IsBoolean()
  isArchived?: boolean;

  @IsOptional()
  @IsObject()
  settingsJson?: Record<string, unknown>;
}

export class CreateInvitationDto {
  @IsOptional()
  @IsEmail()
  invitedEmail?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  invitedMobile?: string;

  @IsOptional()
  @IsEnum(GroupRole)
  role?: GroupRole;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  maxUses?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(720)
  expiresInHours?: number;
}

export class JoinGroupDto {
  @IsString()
  @MinLength(6)
  @MaxLength(128)
  code!: string;
}

export class UpdateMemberRoleDto {
  @IsEnum(GroupRole)
  role!: GroupRole;

  @IsOptional()
  @IsObject()
  permissionsJson?: Record<string, unknown>;
}

export class TransferOwnershipDto {
  @IsString()
  newOwnerId!: string;
}
