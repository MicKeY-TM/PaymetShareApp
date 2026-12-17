import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { PrismaService } from '../../prisma/prisma.service';

interface AuthenticatedSocket extends Socket {
  data: { userId?: string };
}

@WebSocketGateway({
  namespace: '/ws',
  cors: { origin: true, credentials: true },
})
export class RealtimeGateway implements OnGatewayConnection {
  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async handleConnection(client: AuthenticatedSocket): Promise<void> {
    try {
      const token =
        (client.handshake.auth?.token as string | undefined) ??
        client.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');

      if (!token) {
        client.disconnect(true);
        return;
      }

      const payload = await this.jwtService.verifyAsync<{ sub: string; sid: string }>(token, {
        secret: this.config.get<string>('JWT_ACCESS_SECRET'),
      });

      const session = await this.prisma.userSession.findUnique({
        where: { id: payload.sid },
        select: { revokedAt: true, expiresAt: true },
      });
      if (!session || session.revokedAt !== null || session.expiresAt < new Date()) {
        client.disconnect(true);
        return;
      }

      client.data.userId = payload.sub;
      await client.join(`user:${payload.sub}`);
    } catch {
      client.disconnect(true);
    }
  }

  @SubscribeMessage('group:subscribe')
  async handleSubscribeGroup(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() body: { groupId: string; lastSequence?: string },
  ) {
    const userId = client.data.userId;
    if (!userId || !body?.groupId) {
      return { ok: false, error: 'Unauthorized' };
    }

    const member = await this.prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId: body.groupId, userId } },
    });
    if (!member || member.status !== 'ACTIVE') {
      return { ok: false, error: 'Forbidden: not an active group member' };
    }

    await client.join(`group:${body.groupId}`);

    const since = body.lastSequence ? BigInt(body.lastSequence) : 0n;
    const missedEvents = await this.prisma.syncEvent.findMany({
      where: { groupId: body.groupId, sequence: { gt: since } },
      orderBy: { sequence: 'asc' },
      take: 100,
    });

    return {
      ok: true,
      missedEvents: missedEvents.map((e) => ({
        ...e,
        sequence: e.sequence.toString(),
      })),
    };
  }

  emitToGroup(groupId: string, event: string, payload: unknown): void {
    this.server.to(`group:${groupId}`).emit(event, payload);
  }

  emitToUser(userId: string, event: string, payload: unknown): void {
    this.server.to(`user:${userId}`).emit(event, payload);
  }
}
