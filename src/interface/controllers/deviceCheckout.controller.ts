import { validate } from 'class-validator';
import { NextFunction, Request, Response } from 'express';
import { RegisterDeviceDTO } from '../../domain/interfaces/dto/devices/RegisterDeviceDto';
import { UpdateDevicePreferencesDTO } from '../../domain/interfaces/dto/devices/UpdateDevicePreferencesDto';
import { decodeToken } from '../../domain/interfaces/middleware/jwtMiddleware';
import { logger } from '../../infrastructure/logger';
import { DeactivateDevice } from '../../usecases/devices/deactivateDevice';
import { RegisterOrRefreshDevice } from '../../usecases/devices/registerOrRefreshDevice';
import { UpdateDevicePreferences } from '../../usecases/devices/updateDevicePreferences';
import { validationResult } from 'express-validator';

/**
 * Controlador HTTP para gestionar los dispositivos y tokens FCM de una familia.
 *
 * Flujo general:
 * 1. Valida el body con `express-validator` (reglas de ruta).
 * 2. Verifica el JWT `Authorization: Bearer <token>` y extrae `parentId` y
 *    `childrenId` como enteros confiables (evita suplantar otra familia).
 * 3. Construye el DTO tipado y vuelve a validarlo con `class-validator`.
 * 4. Ejecuta el UseCase correspondiente y responde en el formato estándar `{ success, message }`.
 */
export class DeviceCheckoutController {
  constructor(
    private readonly registerOrRefreshUseCase: RegisterOrRefreshDevice,
    private readonly updatePreferencesUseCase: UpdateDevicePreferences,
    private readonly deactivateDeviceUseCase: DeactivateDevice,
  ) {}

  /**
   * Extrae y valida el JWT del header Authorization.
   * Devuelve `null` y responde 401 directamente si falta o es inválido.
   */
  private extractVerifiedClaims(
    req: Request,
    res: Response,
  ): { parentId: number; childrenId: number } | null {
    const authHeader = req.headers.authorization;
    const token =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.substring(7)
        : null;

    if (!token) {
      res.status(401).json({
        success: false,
        message: 'Token de autorización faltante.',
        errorCode: 'UNAUTHORIZED',
      });
      return null;
    }

    const decoded = decodeToken(token);
    const parentId = Number(decoded?.parentId);
    const childrenId = Number(decoded?.childrenId);

    if (
      !decoded?.email ||
      !Number.isInteger(parentId) ||
      parentId <= 0 ||
      !Number.isInteger(childrenId) ||
      childrenId <= 0
    ) {
      res.status(401).json({
        success: false,
        message: 'Error autenticando Token, faltan datos.',
        errorCode: 'UNAUTHORIZED',
      });
      return null;
    }

    return { parentId, childrenId };
  }

  /**
   * POST /api/devices/register
   * Registra un teléfono/tablet o actualiza su `fcmToken` y `deviceRole`.
   */
  async deviceRegister(req: Request, res: Response, next: NextFunction) {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          message: 'Datos inválidos para registrar el dispositivo.',
          errorCode: 'BAD_REQUEST',
          errors: errors.array(),
        });
      }

      const claims = this.extractVerifiedClaims(req, res);
      if (!claims) return;

      const { installationId, fcmToken, deviceRole, platform, deviceLabel } =
        req.body;

      // Construimos el DTO con tipos exactos de la tabla `dispositivos_fcm`
      // y ejecutamos `class-validator` como segunda barrera de seguridad.
      const dto = new RegisterDeviceDTO({
        parentId: claims.parentId,
        childrenId: claims.childrenId,
        installationId,
        fcmToken,
        deviceRole,
        platform,
        deviceLabel,
      });

      const dtoErrors = await validate(dto);
      if (dtoErrors.length > 0) {
        return res.status(400).json({
          success: false,
          message: 'Los datos del dispositivo no cumplen el formato esperado.',
          errorCode: 'BAD_REQUEST',
          errors: dtoErrors,
        });
      }

      await this.registerOrRefreshUseCase.execute(dto);

      return res.status(200).json({
        success: true,
        message: 'Dispositivo registrado correctamente para recibir avisos.',
      });
    } catch (error) {
      logger.error('Error en DeviceCheckoutController.deviceRegister:', error);
      next(error);
    }
  }

  /**
   * PUT /api/devices/preferences
   * Cambia el rol (`PARENT`, `CHILD`, `SHARED`) o apaga/enciende notificaciones
   * de tareas, actividades o logros completados para este dispositivo.
   */
  async updatePreferences(req: Request, res: Response, next: NextFunction) {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          message: 'Datos inválidos al actualizar preferencias.',
          errorCode: 'BAD_REQUEST',
          errors: errors.array(),
        });
      }

      const claims = this.extractVerifiedClaims(req, res);
      if (!claims) return;

      const {
        installationId,
        deviceRole,
        notifyTasks,
        notifyActivities,
        notifyCompletions,
      } = req.body;

      const dto = new UpdateDevicePreferencesDTO({
        parentId: claims.parentId,
        installationId,
        deviceRole,
        notifyTasks,
        notifyActivities,
        notifyCompletions,
      });

      const dtoErrors = await validate(dto);
      if (dtoErrors.length > 0) {
        return res.status(400).json({
          success: false,
          message:
            'Las preferencias enviadas deben coincidir con los tipos esperados.',
          errorCode: 'BAD_REQUEST',
          errors: dtoErrors,
        });
      }

      const updated = await this.updatePreferencesUseCase.execute(dto);
      if (!updated) {
        return res.status(404).json({
          success: false,
          message: 'No se encontró este dispositivo registrado.',
          errorCode: 'NOT_FOUND',
        });
      }

      return res.status(200).json({
        success: true,
        message: 'Preferencias de notificación actualizadas.',
      });
    } catch (error) {
      logger.error(
        'Error en DeviceCheckoutController.updatePreferences:',
        error,
      );
      next(error);
    }
  }

  /**
   * POST /api/devices/unregister
   * Desactiva el dispositivo actual (`is_active = FALSE`) al cerrar sesión.
   */
  async deviceDeactivate(req: Request, res: Response, next: NextFunction) {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          message: 'El ID de instalación es obligatorio para desvincular.',
          errorCode: 'BAD_REQUEST',
          errors: errors.array(),
        });
      }

      const claims = this.extractVerifiedClaims(req, res);
      if (!claims) return;

      const { installationId } = req.body;
      await this.deactivateDeviceUseCase.execute(
        claims.parentId,
        String(installationId).trim(),
      );

      return res.status(200).json({
        success: true,
        message: 'Dispositivo desvinculado de las notificaciones.',
      });
    } catch (error) {
      logger.error(
        'Error en DeviceCheckoutController.deviceDeactivate:',
        error,
      );
      next(error);
    }
  }
}
