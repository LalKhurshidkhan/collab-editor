import {
  canEdit,
  createVersionSchema,
  type Version,
  type VersionWithContent,
} from '@collab/shared';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../database.ts';
import type { RealtimeServer } from '../realtime/RealtimeServer.ts';
import { anyRole, notFound, readId, requireRoom } from '../rooms/requireRoom.ts';
import { restoreVersion } from './restoreVersion.ts';
import { addNamedVersion, findVersion, listVersions } from './versions.ts';

interface VersionRouteDependencies {
  database: Database;
  realtime: RealtimeServer;
}

export function registerVersionRoutes(
  app: FastifyInstance,
  { database, realtime }: VersionRouteDependencies,
): void {
  app.get('/api/rooms/:roomId/versions', async (request): Promise<Version[]> => {
    const { room } = await requireRoom(database, request, anyRole);
    return listVersions(database, room.id);
  });

  app.get(
    '/api/rooms/:roomId/versions/:versionId',
    async (request): Promise<VersionWithContent> => {
      const { room } = await requireRoom(database, request, anyRole);
      const version = await findVersion(database, room.id, readId(request, 'versionId'));
      if (!version) {
        throw notFound();
      }
      return version;
    },
  );

  app.post('/api/rooms/:roomId/versions', async (request, reply) => {
    const { room, user } = await requireRoom(database, request, canEdit);
    const { name } = createVersionSchema.parse(request.body);
    await realtime.useRoom(room.id, (liveRoom) =>
      addNamedVersion(database, room.id, { name, content: liveRoom.text, authorId: user.id }),
    );
    await realtime.refreshRoom(room.id);
    return reply.code(204).send();
  });

  app.post('/api/rooms/:roomId/versions/:versionId/restore', async (request, reply) => {
    const { room, user } = await requireRoom(database, request, canEdit);
    const version = await findVersion(database, room.id, readId(request, 'versionId'));
    if (!version) {
      throw notFound();
    }
    await realtime.useRoom(room.id, (liveRoom) =>
      restoreVersion(database, room.id, liveRoom, version, user.id),
    );
    await realtime.refreshRoom(room.id);
    return reply.code(204).send();
  });
}
