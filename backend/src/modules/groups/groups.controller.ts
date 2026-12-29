import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  CreateGroupDto,
  CreateInvitationDto,
  JoinGroupDto,
  TransferOwnershipDto,
  UpdateGroupDto,
  UpdateMemberRoleDto,
} from './dto/groups.dto';
import { GroupsService } from './groups.service';

class SendChatMessageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  content!: string;
}

@Controller('groups')
@UseGuards(JwtAuthGuard)
export class GroupsController {
  constructor(private readonly groupsService: GroupsService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateGroupDto) {
    return this.groupsService.createGroup(user.userId, dto);
  }

  @Get()
  listMine(@CurrentUser() user: AuthUser) {
    return this.groupsService.listUserGroups(user.userId);
  }

  @Post('join')
  join(@CurrentUser() user: AuthUser, @Body() dto: JoinGroupDto) {
    return this.groupsService.joinByCode(user.userId, dto);
  }

  @Get(':groupId')
  getOne(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string) {
    return this.groupsService.getGroupDetails(groupId, user.userId);
  }

  @Patch(':groupId')
  update(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Body() dto: UpdateGroupDto,
  ) {
    return this.groupsService.updateGroup(groupId, user.userId, dto);
  }

  @Post(':groupId/invitations')
  createInvitation(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Body() dto: CreateInvitationDto,
  ) {
    return this.groupsService.createInvitation(groupId, user.userId, dto);
  }

  @Get(':groupId/invitations')
  listInvitations(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string) {
    return this.groupsService.listInvitations(groupId, user.userId);
  }

  @Patch(':groupId/members/:targetUserId')
  updateMemberRole(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Param('targetUserId') targetUserId: string,
    @Body() dto: UpdateMemberRoleDto,
  ) {
    return this.groupsService.updateMemberRole(groupId, user.userId, targetUserId, dto);
  }

  @Delete(':groupId/members/:targetUserId')
  removeMember(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Param('targetUserId') targetUserId: string,
  ) {
    return this.groupsService.removeMember(groupId, user.userId, targetUserId);
  }

  @Post(':groupId/leave')
  leaveGroup(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string) {
    return this.groupsService.leaveGroup(groupId, user.userId);
  }

  @Post(':groupId/transfer-ownership')
  transferOwnership(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Body() dto: TransferOwnershipDto,
  ) {
    return this.groupsService.transferOwnership(groupId, user.userId, dto);
  }

  @Get(':groupId/activities')
  getActivities(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Query('limit') limit?: string,
  ) {
    return this.groupsService.getActivities(groupId, user.userId, limit ? Number(limit) : 50);
  }

  @Delete(':groupId')
  deleteGroup(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string) {
    return this.groupsService.deleteGroup(groupId, user.userId);
  }

  @Get(':groupId/chat')
  getChat(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string) {
    return this.groupsService.getChatMessages(groupId, user.userId);
  }

  @Post(':groupId/chat')
  sendChat(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Body() dto: SendChatMessageDto,
  ) {
    return this.groupsService.sendChatMessage(groupId, user.userId, dto.content);
  }

  @Post(':groupId/chat/read')
  markChatRead(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string) {
    return this.groupsService.markChatRead(groupId, user.userId);
  }

  @Get(':groupId/timeline')
  getTimeline(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Query('filter') filter?: 'all' | 'chat' | 'expenses' | 'settlements' | 'members',
  ) {
    return this.groupsService.getUnifiedTimeline(groupId, user.userId, filter ?? 'all');
  }
}
