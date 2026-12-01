import { NextFunction, Request, Response } from 'express';
import { CreateActivityDetails } from '../../usecases/activity/createActivityDetails';
import { Activity } from '../../domain/entities/Activity';
import { logger } from '../../infrastructure/logger';
import { CreateActivityDto } from '../../domain/interfaces/dto/activity/CreateActivityDto';
import { CreateActivity } from '../../usecases/activity/createActivity';
import { CreateActivityDetailsDto } from '../../domain/interfaces/dto/activity/CreateActivityDetailsDto';
import { validationResult } from 'express-validator';
import { GetActivity } from '../../usecases/activity/getActivity';
import { GetActivityByKids } from '../../usecases/activity/getActivityByKid';
import { UpdateActivityStatusById } from '../../usecases/activity/updateActivityStatusById';
import { decodeToken } from '../../domain/interfaces/middleware/jwtMiddleware';
import { NotifyFamilyDevices } from '../../usecases/devices/notifyFamilyDevices';

export class ActivityCheckoutController {
  constructor(
    private createActivityDetailUseCase: CreateActivityDetails,
    private createActivityUseCase: CreateActivity,
    private getActivityUseCase: GetActivity,
    private getActivityKidUseCase: GetActivityByKids,
    private updateActivityStatusUseCase: UpdateActivityStatusById,
    private notifyFamilyDevices?: NotifyFamilyDevices,
  ) {}

  async createActivityData(req: Request, res: Response, next: NextFunction) {
    try {
      const { detail } = req.body;

      const authHeader = req.headers.authorization;

      const token =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.substring(7)
          : null;

      if (!token) {
        return res.status(401);
      }

      const decoded = decodeToken(token);
      logger.info(decoded);

      if (!decoded?.parentId || !decoded?.childrenId || !decoded?.email) {
        return res
          .status(401)
          .json({ error: 'Error autenticando Token, faltan datos' });
      }

      const activityDetailsDto = new CreateActivityDetailsDto({
        start_activity_time: detail.start_activity_time,
        expiration_activity_time: detail.expiration_activity_time,
        title_activity: detail.title_activity,
        description_activity: detail.description_activity,
        experience_activity: detail.experience_activity,
      });

      logger.info(
        `Creando actividad para children_id: ${decoded.childrenId} y parent_id: ${decoded.parentId}`,
      );

      const { activityDetailId, error } =
        await this.createActivityDetailUseCase.execute(activityDetailsDto);

      if (!activityDetailId || error) {
        return res.status(400).json({
          success: false,
          message: error || 'Failed to create activity details',
        });
      }

      const createActivityDto = new CreateActivityDto(
        activityDetailId,
        decoded.childrenId,
        Number(decoded.parentId),
        'PENDING',
      );

      // Crear la actividad Principal
      const activityId =
        await this.createActivityUseCase.execute(createActivityDto);
      if (!activityId) {
        logger.error('No se pudo crear la actividad principal');
        return res.status(500).json({
          success: false,
          message: 'No se ha logrado crear la actividad',
        });
      }

      logger.info(`Actividad creada con ID: ${activityId}`);

      // Enviamos push al dispositivo del niño (o compartido) sin bloquear ni
      // abortar la creación si FCM no tiene tokens registrados.
      const excludeInstallationId =
        typeof req.headers['x-installation-id'] === 'string'
          ? req.headers['x-installation-id']
          : undefined;

      await this.notifyFamilyDevices?.execute({
        parentId: Number(decoded.parentId),
        roles: ['CHILD', 'SHARED'],
        preferenceColumn: 'notify_activities',
        excludeInstallationId,
        title: '¡Nueva aventura en Tekko!',
        body: 'Tienes una nueva actividad esperándote hoy.',
        data: {
          route: 'calendar',
          type: 'ACTIVITY_CREATED',
          eventId: `activity_created_${activityId}`,
        },
      });

      return res.status(201).json({
        success: true,
        message: 'Actividad creada exitosamente',
        data: {
          activityId,
          activityDetailId,
        },
      });
    } catch (error) {
      logger.error('Error en createActivityData:', error);
      next(error);
    }
  }

  async getAllActivityData(req: Request, res: Response, next: NextFunction) {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { dateFilter, statusFilter } = req.query;

      if (!dateFilter || typeof dateFilter !== 'string') {
        return res.status(400).json({
          success: false,
          message: 'El parámetro "dateFilter" es requerido',
          errorCode: 'BAD_REQUEST',
        });
      }

      const authHeader = req.headers.authorization;

      const token =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.substring(7)
          : null;

      if (!token) {
        return res.status(401);
      }

      const decoded = decodeToken(token);
      logger.info(decoded);

      if (!decoded?.parentId || !decoded?.childrenId || !decoded?.email) {
        return res
          .status(401)
          .json({ error: 'Error autenticando Token, faltan datos' });
      }

      logger.info(`Obteniendo actividades para la fecha: ${dateFilter}`);

      const activities = await this.getActivityUseCase.execute(
        dateFilter,
        Number(decoded.parentId),
        statusFilter?.toString() || null,
      );

      return res.status(200).json({
        success: true,
        message: `Se encontraron ${activities.length} actividades`,
        data: activities,
      });
    } catch (error) {
      logger.error('Error en getAllActivityData:', error);
      next(error);
    }
  }

  async getActivityByKids(req: Request, res: Response, next: NextFunction) {
    try {
      const { dateFilter } = req.query;

      if (!dateFilter || typeof dateFilter !== 'string') {
        return res.status(400).json({
          success: false,
          message: 'El parámetro "dateFilter" es requerido',
          errorCode: 'BAD_REQUEST',
        });
      }

      const authHeader = req.headers.authorization;

      const token =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.substring(7)
          : null;

      if (!token) {
        return res.status(401);
      }

      const decoded = decodeToken(token);
      logger.info(decoded);

      if (!decoded?.parentId || !decoded?.childrenId || !decoded?.email) {
        return res
          .status(401)
          .json({ error: 'Error autenticando Token, faltan datos' });
      }

      logger.info(`Obteniendo actividades para la fecha: ${dateFilter}`);

      const activities = await this.getActivityKidUseCase.execute(
        dateFilter,
        decoded.childrenId,
      );

      logger.info('Las actividades obtenidas:');
      logger.info(activities);

      return res.status(200).json({
        success: true,
        message: `Se encontraron ${activities.length} actividades`,
        data: activities,
      });
    } catch (error) {
      logger.error('Error en getAllActivityData:', error);
      next(error);
    }
  }

  async updateActivityStatus(req: Request, res: Response, next: NextFunction) {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    try {
      const { activityId } = req.body;

      if (!activityId) {
        return res.status(400).json({
          success: false,
          message: 'El parámetro "activityId" es requerido',
          errorCode: 'BAD_REQUEST',
        });
      }

      const authHeader = req.headers.authorization;

      const token =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.substring(7)
          : null;

      if (!token) {
        return res.status(401);
      }

      const decoded = decodeToken(token);
      logger.info(decoded);

      if (!decoded?.parentId || !decoded?.childrenId || !decoded?.email) {
        return res
          .status(401)
          .json({ error: 'Error autenticando Token, faltan datos' });
      }

      const result = await this.updateActivityStatusUseCase.execute(
        Number(activityId),
        Number(decoded.childrenId),
      );

      if (!result.found) {
        return res.status(404).json({
          success: false,
          message: 'No se ha encontrado la actividad solicitada.',
          errorCode: 'NOT_FOUND',
        });
      }

      const leveledUp = Boolean(
        result.updated &&
          result.experience &&
          result.previousLevel !== undefined &&
          result.experience.level > result.previousLevel,
      );

      // Solo notificamos a los dispositivos de adultos cuando la actividad pasó
      // por primera vez de PENDING a COMPLETED (evita duplicados en reintentos).
      if (result.updated) {
        const excludeInstallationId =
          typeof req.headers['x-installation-id'] === 'string'
            ? req.headers['x-installation-id']
            : undefined;

        await this.notifyFamilyDevices?.execute({
          parentId: Number(decoded.parentId),
          roles: ['PARENT', 'SHARED'],
          preferenceColumn: 'notify_completions',
          excludeInstallationId,
          title: leveledUp
            ? '¡Nuevo nivel en Tekko!'
            : '¡Actividad completada en Tekko!',
          body: leveledUp
            ? 'Se completó una actividad y alcanzó un nuevo nivel.'
            : 'Se completó una actividad de la agenda de hoy.',
          data: {
            route: 'adminHome',
            type: leveledUp ? 'LEVEL_UP' : 'ACTIVITY_COMPLETED',
            eventId: `activity_completed_${activityId}`,
          },
        });
      }

      return res.status(200).json({
        success: true,
        data: 'Actividad actualizado con Exito',
        alreadyCompleted: result.alreadyCompleted,
        earnedExp: result.earnedExp,
        leveledUp,
        experience: result.experience,
      });
    } catch (error) {
      logger.error('Error actualizando la Actividad', { error });
      next(error);
    }
  }
}
