import { NextFunction, Request, Response, Router } from 'express';
import {
  deactivateDeviceValidation,
  registerDeviceValidation,
  updateDevicePreferencesValidation,
} from '../../domain/interfaces/middleware/deviceValidation';
import { ManageDeviceRepository } from '../../infrastructure/repositories/devices/ManageDeviceRepository';
import { DeactivateDevice } from '../../usecases/devices/deactivateDevice';
import { RegisterOrRefreshDevice } from '../../usecases/devices/registerOrRefreshDevice';
import { UpdateDevicePreferences } from '../../usecases/devices/updateDevicePreferences';
import { DeviceCheckoutController } from '../controllers/deviceCheckout.controller';

const router = Router();

// Composición de dependencias siguiendo Clean Architecture (Repo -> UseCases -> Controller)
const manageDeviceRepository = new ManageDeviceRepository();
const registerOrRefreshUseCase = new RegisterOrRefreshDevice(
  manageDeviceRepository,
);
const updatePreferencesUseCase = new UpdateDevicePreferences(
  manageDeviceRepository,
);
const deactivateDeviceUseCase = new DeactivateDevice(manageDeviceRepository);

const deviceCheckoutController = new DeviceCheckoutController(
  registerOrRefreshUseCase,
  updatePreferencesUseCase,
  deactivateDeviceUseCase,
);

/**
 * Registra o refresca un teléfono/tablet en `dispositivos_fcm`.
 * Endpoint final: POST /api/devices/register
 */
router.post(
  '/devices/register',
  [...registerDeviceValidation],
  (req: Request, res: Response, next: NextFunction) =>
    deviceCheckoutController.deviceRegister(req, res, next),
);

/**
 * Actualiza rol (`PARENT`, `CHILD`, `SHARED`) o toggles booleanos de aviso.
 * Endpoint final: PUT /api/devices/preferences
 */
router.put(
  '/devices/preferences',
  [...updateDevicePreferencesValidation],
  (req: Request, res: Response, next: NextFunction) =>
    deviceCheckoutController.updatePreferences(req, res, next),
);

/**
 * Desactiva las notificaciones de este dispositivo cuando se cierra sesión.
 * Endpoint final: POST /api/devices/unregister
 */
router.post(
  '/devices/unregister',
  [...deactivateDeviceValidation],
  (req: Request, res: Response, next: NextFunction) =>
    deviceCheckoutController.deviceDeactivate(req, res, next),
);

export { router as deviceCheckoutRoutes };
